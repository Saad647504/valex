import { io, type Socket } from 'socket.io-client';
import {
  analyticsAPI,
  getAuthToken,
  githubAPI,
  notesAPI,
  notificationsAPI,
  projectAPI,
  sessionAPI,
  taskAPI,
  teamAPI,
  userAPI,
} from '@/lib/api';
import { say } from '@/valexapp/board/toast';
import type {
  ChecklistItem,
  Column,
  Comment,
  DemoState,
  GithubRecentCommit,
  Note,
  Notification,
  PersonKey,
  Priority,
  Project,
  Role,
  Task,
} from './types';

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function nowIso(): string {
  return new Date().toISOString();
}

let idCounter = 0;
function localId(prefix: string): string {
  idCounter += 1;
  return `${prefix}${Date.now().toString(36)}${idCounter}`;
}

/**
 * A short id for one single create, never reused, round-tripped by the
 * server (never stored) in both its HTTP response and its live event -
 * the only thing a task/comment/checklist-step create is ever matched
 * by, instead of guessing from order, a number, or text (see the
 * pendingTaskCreatesByClientId/pendingChecklistCreatesByClientId/
 * pendingCommentClientIds fields below).
 *
 * crypto.randomUUID(), not localId() - two different people's tabs each
 * keep their own idCounter starting from 0, so a counter-based id (even
 * salted with the time) is only unique within one tab, not across two
 * people racing a create at the same moment, which is exactly the case
 * this id exists to tell apart.
 */
function makeClientId(): string {
  return crypto.randomUUID();
}

/**
 * Thrown by an awaited PendingId whose creation already failed - that
 * failure already removed the item and told the person why, so
 * withRollback rolls this queued change back silently instead of
 * announcing the same thing a second time.
 */
class UpstreamCreateFailedError extends Error {}

interface PendingId {
  promise: Promise<string>;
  resolve: (id: string) => void;
  reject: (err: unknown) => void;
}

/** A still-being-created item's eventual real id (or the fact that it never got one) - anything that needs the id while creation is in flight awaits this instead of silently skipping. */
function makePendingId(): PendingId {
  let resolve!: (id: string) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<string>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  promise.catch(() => {});
  return { promise, resolve, reject };
}

function apiErrorMessage(err: unknown): string {
  const anyErr = err as { status?: number; code?: string; body?: { error?: string; message?: string }; message?: string } | null;
  // .message is the human-readable one whenever both are sent (some
  // routes' bodies are {error: CODE, message: text} - see
  // WrongPasswordError/AI_UNAVAILABLE_RESPONSE) - .error alone is the
  // older {error: text} shape most routes still use.
  if (anyErr?.body?.message || anyErr?.body?.error) return (anyErr.body!.message || anyErr.body!.error)!;
  // apiRequest() only ever sets .status on a real HTTP response, and its
  // own TIMEOUT already carries a friendly message of its own - anything
  // else with neither is fetch() itself throwing (no server reached at
  // all), surfaced by the browser as "Failed to fetch" or similar.
  if (typeof anyErr?.status !== 'number' && anyErr?.code !== 'TIMEOUT') return "Can't reach the server. Try again.";
  return anyErr?.message || "That didn't work. Try again.";
}

const PRIORITY_TO_DEMO: Record<string, Priority> = { LOW: 'Low', MEDIUM: 'Medium', HIGH: 'High', URGENT: 'Urgent' };
const PRIORITY_TO_SERVER: Record<Priority, 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'> = {
  Low: 'LOW',
  Medium: 'MEDIUM',
  High: 'HIGH',
  Urgent: 'URGENT',
};

const ROLE_TO_DEMO: Record<string, Role> = { OWNER: 'Admin', ADMIN: 'Admin', MEMBER: 'Member', VIEWER: 'Viewer' };
const ROLE_TO_SERVER: Record<Role, 'ADMIN' | 'MEMBER' | 'VIEWER'> = { Admin: 'ADMIN', Member: 'MEMBER', Viewer: 'VIEWER' };

// No cream here: on the paper cards it would be invisible.
const PALETTE = ['#b5cfa0', '#f3b9a0', '#fdd257', '#a9cfe0', '#e6b8d9', '#c9b2e6', '#93cfc0'];
function colorForUserId(userId: string): string {
  let hash = 0;
  for (let i = 0; i < userId.length; i++) hash = (hash * 31 + userId.charCodeAt(i)) >>> 0;
  return PALETTE[hash % PALETTE.length];
}

function formatEstimate(minutes: number | null | undefined): string {
  if (!minutes) return '';
  if (minutes % 60 === 0) return `${minutes / 60} h`;
  if (minutes < 60) return `${minutes} m`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} m`;
}

/** Best-effort parse of labels like "2 h", "30 m", "1.5 h" back into minutes. */
function parseEstimateMinutes(label: string): number | undefined {
  const trimmed = label.trim();
  if (!trimmed) return undefined;
  let total = 0;
  let matched = false;
  const hourMatch = trimmed.match(/(\d+(?:\.\d+)?)\s*h/i);
  if (hourMatch) {
    total += parseFloat(hourMatch[1]) * 60;
    matched = true;
  }
  const minMatch = trimmed.match(/(\d+)\s*m/i);
  if (minMatch) {
    total += parseInt(minMatch[1], 10);
    matched = true;
  }
  if (!matched) {
    const n = parseFloat(trimmed);
    if (!Number.isNaN(n)) {
      total = n * 60;
      matched = true;
    }
  }
  return matched ? Math.round(total) : undefined;
}

/** The Activity model stores a single pre-built English sentence (lib/activity.ts); this maps its `type` back to the {verb, rest} shape the activity rail renders around the task tag. */
function describeActivity(type: string, description: string): { verb: string; rest: string } {
  switch (type) {
    case 'TASK_MOVED': {
      const m = description.match(/to (.+)$/);
      return { verb: 'moved', rest: m ? `to ${m[1]}` : '' };
    }
    case 'TASK_ASSIGNED': {
      const m = description.match(/to (.+)$/);
      return { verb: 'assigned', rest: m ? `to ${m[1]}` : '' };
    }
    case 'TASK_CREATED':
      return { verb: 'created', rest: '' };
    case 'TASK_UPDATED':
      return { verb: 'updated', rest: '' };
    case 'TASK_DELETED':
      return { verb: 'deleted', rest: '' };
    case 'COMMENT_ADDED':
      return { verb: 'commented on', rest: '' };
    default:
      return { verb: description, rest: '' };
  }
}

interface ServerUser {
  id: string;
  firstName: string;
  lastName: string;
  email?: string;
  avatar?: string | null;
}

// The live socket echo of a comment/checklist item this tab itself just
// created carries the clientId it was sent with, back; the embedded one in
// a task's initial load payload never has one to echo.
interface ServerComment {
  id: string;
  content: string;
  author: ServerUser;
  clientId?: string | null;
}

interface ServerChecklistItem {
  id: string;
  text: string;
  completed: boolean;
  clientId?: string | null;
}

interface ServerTask {
  id: string;
  number: number;
  title: string;
  description: string | null;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  estimatedMinutes: number | null;
  dueDate: string | null;
  projectId: string;
  columnId: string;
  position: number;
  assignee: ServerUser | null;
  comments?: ServerComment[];
  checklistItems?: ServerChecklistItem[];
  focusSessions?: { actualDuration: number | null }[];
  // Only ever present on the task-created HTTP response/event for a task
  // this tab (or another tab of the same account) just created - see
  // makeClientId().
  clientId?: string;
}

interface ServerActivity {
  taskId: string;
  actor: ServerUser;
  type: string;
  description: string;
  createdAt: string;
}

interface ServerInvitation {
  id: string;
  email: string;
  role: string;
}

interface ServerNotificationData {
  taskId?: string;
  invitationId?: string;
}

interface ServerNotification {
  id: string;
  isRead: boolean;
  message: string;
  title: string;
  createdAt: string;
  type: string;
  data?: ServerNotificationData | null;
}

interface ServerNote {
  id: string;
  title: string;
  content?: string | null;
  tags?: string[];
  color: string;
  isPrivate: boolean;
  isPinned: boolean;
  createdAt: string;
}

interface ServerSession {
  id: string;
  startedAt: string;
  pausedMs?: number | null;
  pausedAt?: string | null;
  status?: string;
  project?: { key: string } | null;
  task?: { number: number } | null;
}

interface ServerColumn {
  id: string;
  position: number;
  tasks: ServerTask[];
}

interface ServerProject {
  id: string;
  key: string;
  name: string;
  description: string | null;
  owner: ServerUser;
  members: { userId: string; role: string; user: ServerUser }[];
  columns: ServerColumn[];
}

/** An empty-but-type-valid stand-in for Notification.invite.projectSeed - never actually read for a server-backed invite (accepting re-loads everything from the server instead), but the field is required by the shared demo/server interface. */
const EMPTY_PROJECT_SEED: Omit<Project, 'seq'> & { seq?: number } = {
  key: '',
  name: '',
  desc: '',
  own: false,
  who: [],
  roles: {},
  invites: [],
  tasks: [],
  activity: [],
};

const EMPTY_STATE: DemoState = {
  people: {},
  me: { first: '', last: '', username: '', email: '', color: '#c9b2e6', initials: '' },
  projects: [],
  activeProjectIndex: 0,
  notes: [],
  notifications: [],
  focus: { projectKey: null, taskId: null, seconds: 0, running: false },
  focusHistory: new Array(14).fill(0),
  finishedHistory: new Array(14).fill(0),
  settings: { deskTheme: 'B', reducedMotion: false },
  boardFilter: 'all',
  activityRailOpen: true,
  signedIn: true,
  lastInviteLink: null,
  loadStatus: 'loading',
};

/**
 * The server-backed implementation of the same interface DemoStore
 * gives valexapp's screens - the screens themselves never change.
 * Mutators apply locally first and fire the matching request in the
 * background, rolling back and toasting a reason if the server
 * refuses; a socket connection keeps every open project's tasks,
 * comments, checklists, people and notifications current without a
 * refresh.
 */
class ServerStore {
  private state: DemoState = EMPTY_STATE;
  private listeners = new Set<() => void>();
  private meUserId: string | null = null;
  private socket: Socket | null = null;
  private loadPromise: Promise<void> | null = null;
  private onOffline: (() => void) | null = null;
  private onOnline: (() => void) | null = null;

  private projectIdByKey = new Map<string, string>();
  private columnIdsByProjectId = new Map<string, string[]>();
  private taskLocation = new Map<string, { projectId: string; number: number }>();
  private taskCuidByNumber = new Map<string, Map<number, string>>();
  private checklistItemIds = new Map<string, string[]>();
  // The client's own Task has no position field - order within a column
  // is just array order. This is the only record of each task's real,
  // server-side float position, keyed by its cuid - needed to put a task
  // created/updated/moved by someone else in the right spot among
  // siblings instead of just wherever (see insertTaskInOrder()).
  private taskPositionByCuid = new Map<string, number>();
  // One entry per locally-created task still waiting to be settled by
  // either this client's own createTask() response or the task-created
  // echo for that same task, keyed by the clientId that create sent -
  // whichever of those two arrives first deletes it, so the other knows
  // not to insert a second copy under a different id. Never matched by
  // order or by number: the task-created event this project's room gets
  // for someone else's concurrent create (or this account's own, from a
  // different tab) carries a clientId this map never has an entry for,
  // which is exactly what tells onTaskUpserted() it's a brand new task,
  // not this tab's.
  private pendingTaskCreatesByClientId = new Map<string, { projectKey: string; provisionalId: number }>();
  // Only ever decremented (via ++ below) into negative numbers - a real
  // task's own number, from the server, is always positive, so a
  // provisional id can never collide with one, here or in another tab of
  // this same session.
  private tempTaskIdCounter = 0;
  private invitationIds = new Map<string, Map<string, string>>();
  private personKeyByUserId = new Map<string, string>();
  private userIdByPersonKey = new Map<string, string>();
  private usedPersonKeys = new Set(['DU', 'UN', 'SYS']);
  private activeFocusSessionId: string | null = null;
  // Each of these lets a change made while its item is still being
  // created - before the real id above is known - wait for that id
  // (or for the creation's own failure) instead of silently doing
  // nothing or firing against a temporary id. See awaitTaskCuid() etc.
  private taskCuidWaiters = new Map<string, Map<number, PendingId>>();
  private checklistItemWaiters = new Map<string, Map<number, PendingId>>();
  // Same clientId-matching idea as pendingTaskCreatesByClientId, for a
  // checklist step this tab just added - keyed by the clientId that
  // addChecklistItem() sent, not by "whichever placeholder is still
  // empty", which is exactly the guess that let someone else's step (or
  // this account's own, from another tab) steal this tab's own pending
  // slot.
  private pendingChecklistCreatesByClientId = new Map<string, { taskCuid: string; index: number }>();
  // A comment this tab just posted, not yet confirmed by its own live
  // comment-added echo - that echo's clientId is deleted from here the
  // moment it arrives, which is what tells onCommentAdded() "already
  // shown, optimistically, by addComment() itself" rather than "append
  // it" (true for someone else's comment, and for this account's own
  // from a different tab, which never added anything to this set).
  private pendingCommentClientIds = new Set<string>();
  private noteCreateWaiters = new Map<string, PendingId>();
  private projectCreateWaiters = new Map<string, PendingId>();
  private focusSessionWaiter: PendingId | null = null;
  // A waiter is deleted once it resolves, so looking it up again later -
  // from a form that opened before the real id arrived and is still open -
  // would wrongly fall through to "this was never a pending id" and hand
  // back the temporary one. These two never get deleted, so a stale local
  // id (a note's own id, or a task's pre-renumber number) keeps resolving
  // to its real one for as long as the store is loaded.
  private noteIdAliases = new Map<string, string>();
  private taskNumberAliases = new Map<string, Map<number, number>>();

  constructor() {
    this.ensureLoaded();
  }

  // ---- lifecycle ----
  hydrateFromStorage() {
    this.ensureLoaded();
  }

  private ensureLoaded(): Promise<void> {
    if (!this.loadPromise) this.loadPromise = this.loadAll();
    return this.loadPromise;
  }

  private async loadAll(): Promise<void> {
    // Reused for reconnect catch-up and after accepting an invite by
    // notification/link, not just the very first load - so whichever
    // project was open stays open, rather than jumping back to the
    // first one every time.
    const previousActiveKey = this.state.projects[this.state.activeProjectIndex]?.key;
    try {
      const me = await userAPI.getCurrentUser();
      this.meUserId = me.id;
      this.personKeyByUserId.set(me.id, 'DU');
      this.userIdByPersonKey.set('DU', me.id);

      const [{ projects: serverProjects }, { notes: serverNotes }, { notifications: serverNotifications }, analytics, active] =
        await Promise.all([
          projectAPI.getProjects(),
          notesAPI.getNotes(),
          notificationsAPI.getNotifications(false, 50),
          analyticsAPI.getMyWindow(14, Intl.DateTimeFormat().resolvedOptions().timeZone).catch(() => null),
          sessionAPI.getActiveSession().catch(() => ({ session: null })),
        ]);

      const people: DemoState['people'] = {
        UN: { name: 'Unassigned', color: '#c7c7c7' },
        SYS: { name: 'Valex', color: '#8f8f8f' },
      };
      // Project.key is unique per *owner* on the server, not worldwide -
      // someone who owns "FT" and is also a member of someone else's "FT"
      // would otherwise get two projects presenting the exact same key,
      // and every lookup below keys off that string. Disambiguating once,
      // here, before anything else touches it, means every one of this
      // class's other ~30 call sites (which all already read p.key, never
      // the raw server key) just keeps working unchanged.
      const displayKeyById = displayKeysFor(serverProjects as ServerProject[]);
      const projects = await Promise.all(
        (serverProjects as ServerProject[]).map((p) => this.mapProject(p, people, displayKeyById.get(p.id)!))
      );

      // Every task's comments and checklist arrive already embedded in
      // the project payload above (DEEP_INCLUDE on the backend) - mapTask()
      // reads them straight off ServerTask, no separate per-task request
      // needed (a project with 50 tasks used to cost 100+ of them here).

      // Activity, per project.
      await Promise.all(
        projects.map(async (project) => {
          const serverId = this.projectIdByKey.get(project.key);
          if (!serverId) return;
          try {
            const res = await fetchActivity(serverId);
            project.activity = res
              .map((a: ServerActivity) => {
                const loc = this.taskLocation.get(a.taskId);
                if (!loc) return null;
                this.ensurePerson(a.actor, people);
                const { verb, rest } = describeActivity(a.type, a.description);
                return { person: this.personKeyFor(a.actor), verb, taskId: loc.number, rest, at: a.createdAt };
              })
              .filter((x): x is NonNullable<typeof x> => !!x);
          } catch {
            /* best-effort */
          }
        })
      );

      // Pending invites, for projects I admin/own.
      await Promise.all(
        projects.map(async (project) => {
          const serverId = this.projectIdByKey.get(project.key);
          const myRole = project.own ? 'Admin' : project.roles.DU;
          if (!serverId || myRole !== 'Admin') return;
          try {
            const { invitations } = await teamAPI.getProjectInvitations(serverId);
            project.invites = (invitations || []).map((inv: ServerInvitation) => [inv.email, ROLE_TO_DEMO[inv.role] ?? 'Member']);
            const ids = new Map<string, string>();
            for (const inv of invitations || []) ids.set(inv.email, inv.id);
            this.invitationIds.set(project.key, ids);
          } catch {
            /* best-effort */
          }
        })
      );

      // GitHub: whether a GitHub App is configured on this server at
      // all ("Connect GitHub" is hidden for real accounts when it
      // isn't), then each project's own connection status.
      let githubEnabled = false;
      try {
        githubEnabled = (await githubAPI.getConfig()).enabled;
      } catch {
        /* best-effort - stays hidden if the check itself fails */
      }
      if (githubEnabled) {
        await Promise.all(
          projects.map(async (project) => {
            const serverId = this.projectIdByKey.get(project.key);
            if (!serverId) return;
            try {
              this.applyGithubStatus(project, await githubAPI.getProjectStatus(serverId));
            } catch {
              /* best-effort */
            }
          })
        );
      }

      const notes: Note[] = (serverNotes as ServerNote[]).map((n) => ({
        id: n.id,
        t: n.title,
        b: n.content ?? '',
        g: (n.tags && n.tags[0]) || '',
        c: NOTE_COLOR_INDEX(n.color),
        pv: n.isPrivate,
        pinned: n.isPinned,
        createdAt: n.createdAt,
      }));

      const notifications: Notification[] = (serverNotifications as ServerNotification[]).map((n) => this.mapNotification(n));

      const daily = analytics?.daily ?? [];
      const focusHistory = daily.length === 14 ? daily.map((d: { focusMinutes: number }) => d.focusMinutes) : new Array(14).fill(0);
      const finishedHistory = daily.length === 14 ? daily.map((d: { tasksFinished: number }) => d.tasksFinished) : new Array(14).fill(0);

      const session = active?.session ?? null;
      this.activeFocusSessionId = session?.id ?? null;
      const focus = session
        ? {
            projectKey: session.project?.key ?? null,
            taskId: session.task ? session.task.number : null,
            seconds: elapsedSecondsFromSession(session),
            running: session.status === 'ACTIVE',
          }
        : { projectKey: null, taskId: null, seconds: 0, running: false };

      const first = me.firstName || '';
      const last = me.lastName || '';
      this.state = {
        people,
        me: {
          first,
          last,
          username: me.username,
          email: me.email,
          color: me.avatarColor || '#c9b2e6',
          initials: ((first[0] || '') + (last[0] || '')).toUpperCase() || 'ME',
        },
        projects,
        activeProjectIndex: Math.max(0, projects.findIndex((p) => p.key === previousActiveKey)),
        notes,
        notifications,
        focus,
        focusHistory,
        finishedHistory,
        settings: { deskTheme: (me.chosenDesk as 'A' | 'B' | 'C') || 'B', reducedMotion: !!me.reducedMotion },
        boardFilter: 'all',
        activityRailOpen: true,
        signedIn: true,
        lastInviteLink: null,
        loadStatus: 'loaded',
        githubEnabled,
      };
      this.emit();
      this.connectSocket();
    } catch (err) {
      // A load that was already in flight when the connection dropped
      // fails with a raw "Failed to fetch" - truthful, but it would stomp
      // the clearer "Reconnecting…" that the offline/disconnect handlers
      // below already put up, undoing the honesty this is for in the
      // first place. Offline, that message already says what's going on.
      if (typeof navigator === 'undefined' || navigator.onLine) say(apiErrorMessage(err));
      // Unlike every other mutation's rollback, there's no earlier good
      // state to fall back to on the very first load - board/projects
      // screens read this to offer "Try again" instead of silently
      // staying blank forever.
      this.update((d) => {
        d.loadStatus = 'failed';
      });
    }
  }

  /**
   * The very first load (or the last retry of it) failed, and
   * ensureLoaded()'s memoized promise would otherwise never run loadAll()
   * again on its own - this is the only way back for "Try again".
   */
  retryLoad() {
    this.update((d) => {
      d.loadStatus = 'loading';
    });
    this.loadPromise = this.loadAll();
  }

  private connectSocket() {
    if (this.socket) return;
    const token = getAuthToken();
    if (!token) return;
    const wsUrl = process.env.NEXT_PUBLIC_WS_URL || undefined;
    // WebSocket-only, matching the server (backend/src/realtime/socket.ts)
    // - engine.io's HTTP long-polling transport has a crash on a dropped
    // connection that takes the whole backend process down, not just
    // this one socket; skipping it client-side too avoids ever
    // negotiating it in the first place.
    const socket = io(wsUrl || '', { auth: { token }, transports: ['websocket'] });
    this.socket = socket;

    // Reconnect catches up, and "Connected" is only ever shown once
    // that's actually true - never a static badge that claims it
    // regardless of the real socket state.
    let wasDisconnected = false;
    const rejoin = () => {
      this.projectIdByKey.forEach((serverId) => socket.emit('join-project', serverId));
      if (wasDisconnected) {
        wasDisconnected = false;
        void this.loadAll().then(() => say('Connected'));
      }
    };
    const markDisconnected = () => {
      wasDisconnected = true;
      say('Reconnecting…');
    };
    socket.on('connect', rejoin);
    socket.on('disconnect', markDisconnected);
    // The socket's own 'disconnect' only fires once the server misses a
    // heartbeat - up to the ping interval/timeout combined, tens of
    // seconds on a connection that just went silent rather than erroring.
    // The browser knows its network dropped immediately, so use that to
    // say so right away instead of waiting on the slower path, and nudge
    // the client to retry as soon as the network's back rather than
    // waiting out its own backoff delay.
    this.onOffline = markDisconnected;
    this.onOnline = () => {
      if (!socket.connected) socket.connect();
      // A blip the socket itself survived (brief enough that it never
      // missed its heartbeat) never disconnects, so 'connect' never fires
      // again to clear wasDisconnected and say "Connected" - without this,
      // the last thing the person ever heard was "Reconnecting…".
      else rejoin();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('offline', this.onOffline);
      window.addEventListener('online', this.onOnline);
    }

    socket.on('task-created', ({ task }: { task: ServerTask }) => this.onTaskUpserted(task));
    socket.on('task-updated', ({ task }: { task: ServerTask }) => this.onTaskUpserted(task));
    socket.on('task-moved', ({ task }: { task: ServerTask }) => this.onTaskUpserted(task));
    socket.on('task-deleted', ({ taskId }: { taskId: string }) => this.onTaskDeleted(taskId));
    socket.on('comment-added', ({ taskId, comment }: { taskId: string; comment: ServerComment }) => this.onCommentAdded(taskId, comment));
    socket.on('checklist-item-added', ({ taskId, item }: { taskId: string; item: ServerChecklistItem }) => this.onChecklistAdded(taskId, item));
    socket.on('checklist-item-updated', ({ taskId, item }: { taskId: string; item: ServerChecklistItem }) => this.onChecklistUpdated(taskId, item));
    socket.on('checklist-item-deleted', ({ taskId, itemId }: { taskId: string; itemId: string }) =>
      this.onChecklistDeleted(taskId, itemId)
    );
    socket.on('project-updated', ({ project }: { project: ServerProject }) => this.onProjectUpdated(project));
    socket.on('github-connection-updated', ({ projectId, ...status }: { projectId: string } & Parameters<ServerStore['applyGithubStatus']>[1]) =>
      this.onGithubStatusUpdated(projectId, status)
    );
    socket.on('member-joined', ({ projectId, member }: { projectId: string; member: { user: ServerUser; role: string } }) =>
      this.onMemberJoined(projectId, member)
    );
    socket.on('member-removed', ({ projectId, userId }: { projectId: string; userId: string }) =>
      this.onMemberRemoved(projectId, userId)
    );
    socket.on('member-role-updated', ({ projectId, userId, role }: { projectId: string; userId: string; role: string }) =>
      this.onMemberRoleUpdated(projectId, userId, role)
    );
    socket.on('notification-created', ({ notification }: { notification: ServerNotification }) => this.onNotificationCreated(notification));
    socket.on('removed-from-project', ({ projectId }: { projectId: string }) =>
      this.onProjectGoneForMe(projectId, 'You were removed from that project')
    );
    socket.on('project-deleted', ({ projectId }: { projectId: string }) =>
      this.onProjectGoneForMe(projectId, 'That project was deleted')
    );

    rejoin();
  }

  /**
   * Tears down everything tied to whoever was signed in, so the next
   * person to sign in on this same page gets a genuinely fresh store
   * rather than this one's leftover projects, socket and listeners.
   * Called on sign-out and account deletion (see auth.tsx) - never
   * reused afterwards, since getServerStore() drops this instance for a
   * brand new one on its next call.
   */
  teardown() {
    if (typeof window !== 'undefined') {
      if (this.onOffline) window.removeEventListener('offline', this.onOffline);
      if (this.onOnline) window.removeEventListener('online', this.onOnline);
    }
    this.onOffline = null;
    this.onOnline = null;
    this.socket?.disconnect();
    this.socket = null;
    this.listeners.clear();
  }

  /**
   * Same person, same store, but the token changed under it (just
   * changed their password - see settingsview.tsx) - the old socket's
   * handshake auth is now stale and would get dropped by the same
   * passwordChangedAt check the backend runs for a plain HTTP request
   * (backend/src/routes/users.routes.ts), so reconnect with the new one
   * instead of waiting for that to happen.
   */
  reconnectSocket() {
    this.socket?.disconnect();
    this.socket = null;
    this.connectSocket();
  }

  // ---- shared state plumbing ----
  private emit() {
    this.listeners.forEach((l) => l());
  }

  private update(mutate: (draft: DemoState) => void) {
    const draft = clone(this.state);
    mutate(draft);
    this.state = draft;
    this.emit();
  }

  /** Applies `optimisticMutate` immediately; if `serverCall` throws, restores the pre-mutation state and toasts why. Fire-and-forget by design - no screen awaits a store mutator. */
  /**
   * Applies `optimisticMutate` now; if `serverCall` then fails, applies
   * `undoMutate` to undo just that one change - never a full snapshot
   * restore, which would also discard whatever anyone else's live
   * updates changed in the meantime. `undoMutate` runs against the
   * state as it is *then*, not a stale copy from before the optimistic
   * update - so it has to find whatever it's reverting by a stable key
   * (a project's key, a task's id), never by an index or object
   * reference that might not point at the same thing anymore.
   */
  private async withRollback<T>(
    optimisticMutate: (d: DemoState) => void,
    serverCall: () => Promise<T>,
    undoMutate: (d: DemoState) => void
  ): Promise<T | null> {
    this.update(optimisticMutate);
    try {
      return await serverCall();
    } catch (err) {
      this.update(undoMutate);
      // The item this change was waiting on already failed to be
      // created, and that failure already said so - don't say it again
      // for every change that happened to be queued behind it.
      if (!(err instanceof UpstreamCreateFailedError)) say(apiErrorMessage(err));
      return null;
    }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): DemoState => this.state;

  isStorageAvailable(): boolean {
    return true;
  }

  getLastInviteLink(): string | null {
    return this.state.lastInviteLink;
  }

  /** The real backend id behind a project key - AI chat/suggestions need it; nothing in the demo shape itself carries one. */
  getRealProjectId(key: string): string | undefined {
    return this.projectIdByKey.get(key);
  }

  /**
   * Same id as getRealProjectId, but waits for it instead of returning
   * undefined when it isn't known *yet* - either the initial loadAll()
   * fetch is still in flight (a signed-in person can ask before it
   * resolves), or the project itself is still mid-creation. AI chat and
   * suggestions use this so a real account is never silently treated as
   * the no-account demo just because of that timing.
   */
  async awaitRealProjectId(key: string): Promise<string> {
    const known = this.projectIdByKey.get(key);
    if (known) return known;
    await this.ensureLoaded();
    return this.projectIdByKey.get(key) ?? this.awaitProjectServerId(key);
  }

  // ---- id / person mapping ----
  private registerTask(projectId: string, number: number, cuid: string) {
    this.taskLocation.set(cuid, { projectId, number });
    const key = this.keyForProjectId(projectId);
    if (!key) return;
    let map = this.taskCuidByNumber.get(key);
    if (!map) {
      map = new Map();
      this.taskCuidByNumber.set(key, map);
    }
    map.set(number, cuid);
  }

  private keyForProjectId(projectId: string): string | undefined {
    let found: string | undefined;
    this.projectIdByKey.forEach((id, key) => {
      if (id === projectId) found = key;
    });
    return found;
  }

  private ensurePerson(user: ServerUser, people: DemoState['people'] = this.state.people) {
    const key = this.personKeyFor(user);
    if (!people[key]) {
      people[key] = { name: `${user.firstName} ${user.lastName}`.trim(), color: colorForUserId(user.id) };
    }
  }

  private personKeyFor(user: ServerUser): PersonKey {
    if (user.id === this.meUserId) return 'DU';
    const existing = this.personKeyByUserId.get(user.id);
    if (existing) return existing;
    const base = (((user.firstName || '')[0] || '') + ((user.lastName || '')[0] || '')).toUpperCase() || 'PX';
    let key = base;
    let n = 1;
    while (this.usedPersonKeys.has(key)) {
      n += 1;
      key = base + n;
    }
    this.usedPersonKeys.add(key);
    this.personKeyByUserId.set(user.id, key);
    this.userIdByPersonKey.set(key, user.id);
    return key;
  }

  private userIdFor(key: PersonKey): string | undefined {
    if (key === 'DU') return this.meUserId ?? undefined;
    return this.userIdByPersonKey.get(key);
  }

  private columnIdFor(serverProjectId: string, column: Column): string | undefined {
    const ids = this.columnIdsByProjectId.get(serverProjectId) ?? [];
    return column === 2 ? ids[ids.length - 1] : ids[column];
  }

  private columnIndexFor(serverProjectId: string, columnId: string): Column {
    const ids = this.columnIdsByProjectId.get(serverProjectId) ?? [];
    const idx = ids.indexOf(columnId);
    // The board shows three columns. If a project ever has more, the extra ones count as "In progress".
    if (idx <= 0) return 0;
    return idx === ids.length - 1 ? 2 : 1;
  }

  private async mapProject(p: ServerProject, people: DemoState['people'], displayKey: string): Promise<Project> {
    this.projectIdByKey.set(displayKey, p.id);
    const sortedColumns = [...p.columns].sort((a, b) => a.position - b.position);
    this.columnIdsByProjectId.set(
      p.id,
      sortedColumns.map((c) => c.id)
    );

    const isOwner = p.owner.id === this.meUserId;
    this.ensurePerson(p.owner, people);
    const ownerKey = this.personKeyFor(p.owner);
    const who: PersonKey[] = [ownerKey];
    const roles: Partial<Record<PersonKey, Role>> = { [ownerKey]: 'Admin' };
    for (const m of p.members) {
      this.ensurePerson(m.user, people);
      const key = this.personKeyFor(m.user);
      if (!who.includes(key)) who.push(key);
      roles[key] = ROLE_TO_DEMO[m.role] ?? 'Member';
    }

    const tasks: Task[] = [];
    for (const column of sortedColumns) {
      for (const t of column.tasks) tasks.push(this.mapTask(t, p.id, people));
    }

    return {
      key: displayKey,
      name: p.name,
      desc: p.description ?? '',
      own: isOwner,
      who,
      roles,
      invites: [],
      tasks,
      activity: [],
      seq: tasks.reduce((max, t) => Math.max(max, t.id), 0),
    };
  }

  private mapTask(t: ServerTask, serverProjectId: string, people: DemoState['people'] = this.state.people): Task {
    this.registerTask(serverProjectId, t.number, t.id);
    this.taskPositionByCuid.set(t.id, t.position);
    let w: PersonKey = 'UN';
    if (t.assignee) {
      this.ensurePerson(t.assignee, people);
      w = this.personKeyFor(t.assignee);
    }
    // Comments/checklist only arrive embedded on the project payload
    // (loadAll()'s DEEP_INCLUDE) - a socket echo for a task doesn't carry
    // them, so a brand new task from one of those just starts empty.
    const cm: Comment[] = (t.comments ?? []).map((c) => {
      this.ensurePerson(c.author, people);
      return [this.personKeyFor(c.author), c.content] as Comment;
    });
    const ck: ChecklistItem[] = (t.checklistItems ?? []).map((it) => [it.text, it.completed] as ChecklistItem);
    if (t.checklistItems) this.checklistItemIds.set(t.id, t.checklistItems.map((it) => it.id));
    // Same embedding as comments/checklist - the task's logged focus time
    // is the sum of its own COMPLETED sessions (lib/focusSession.ts's
    // actualDuration, in seconds), not a value that ever lived on the
    // task row itself. A still-running session isn't counted here; it's
    // restored separately, live, from GET /api/sessions/active.
    const ft = Math.round((t.focusSessions ?? []).reduce((sum, s) => sum + (s.actualDuration ?? 0), 0) / 60);
    return {
      id: t.number,
      c: this.columnIndexFor(serverProjectId, t.columnId),
      t: t.title,
      w,
      p: PRIORITY_TO_DEMO[t.priority] ?? 'Medium',
      e: formatEstimate(t.estimatedMinutes),
      n: t.description ?? '',
      cm,
      ck,
      due: t.dueDate ? t.dueDate.slice(0, 10) : null,
      ft,
    };
  }

  private mapNotification(n: ServerNotification): Notification {
    const data = n.data || {};
    this.rawNotificationData.set(n.id, data);
    const loc = data.taskId ? this.taskLocation.get(data.taskId) : undefined;
    const projectKeyForTask = loc ? this.keyForProjectId(loc.projectId) : undefined;
    const base: Notification = {
      id: n.id,
      unread: !n.isRead,
      person: 'SYS',
      headline: n.message || n.title,
      at: n.createdAt,
      taskId: loc?.number,
      projectKeyForTask,
    };
    if (n.type === 'TEAM_INVITE') {
      base.invite = { projectName: '', projectSeed: EMPTY_PROJECT_SEED };
    }
    return base;
  }

  // ---- projects ----
  activeProject(): Project {
    return this.state.projects[this.state.activeProjectIndex];
  }

  projectByKey(key: string): Project | undefined {
    return this.state.projects.find((p) => p.key === key);
  }

  openProject(index: number) {
    this.update((d) => {
      if (index >= 0 && index < d.projects.length) {
        d.activeProjectIndex = index;
        d.boardFilter = 'all';
      }
    });
  }

  createProject(name: string, desc: string) {
    this.update((d) => {
      const base =
        (name
          .split(/\s+/)
          .map((x) => x[0])
          .join('') + name.toUpperCase().replace(/[^A-Z]/g, ''))
          .toUpperCase()
          .replace(/[^A-Z]/g, '')
          .slice(0, 2) || 'PR';
      let key = base;
      while (d.projects.some((p) => p.key === key)) key = key[0] + String.fromCharCode(65 + Math.floor(Math.random() * 26));
      d.projects.push({ key, name, desc, own: true, who: ['DU'], roles: { DU: 'Admin' }, invites: [], tasks: [], activity: [], seq: 0 });
      d.activeProjectIndex = d.projects.length - 1;
      d.boardFilter = 'all';
    });
    const key = this.state.projects[this.state.activeProjectIndex].key;
    const waiter = makePendingId();
    this.projectCreateWaiters.set(key, waiter);
    void projectAPI
      .createProject({ name, description: desc, key })
      .then(({ project }: { project: ServerProject }) => {
        this.projectIdByKey.set(project.key, project.id);
        this.columnIdsByProjectId.set(
          project.id,
          [...project.columns].sort((a, b) => a.position - b.position).map((c) => c.id)
        );
        this.projectCreateWaiters.delete(key);
        waiter.resolve(project.id);
      })
      .catch((err: unknown) => {
        this.projectCreateWaiters.delete(key);
        waiter.reject(new UpstreamCreateFailedError());
        this.update((d) => {
          d.projects = d.projects.filter((p) => p.key !== key);
          if (d.activeProjectIndex >= d.projects.length) d.activeProjectIndex = Math.max(0, d.projects.length - 1);
        });
        say(apiErrorMessage(err));
      });
  }

  renameProject(index: number, name: string, desc: string) {
    const project = this.state.projects[index];
    if (!project) return;
    const projectKey = project.key;
    const previousName = project.name;
    const previousDesc = project.desc;
    void this.withRollback(
      (d) => {
        const p = d.projects.find((pr) => pr.key === projectKey);
        if (!p) return;
        p.name = name;
        p.desc = desc;
      },
      async () => {
        const serverId = await this.awaitProjectServerId(projectKey);
        await projectAPI.updateProject(serverId, { name, description: desc });
      },
      (d) => {
        const p = d.projects.find((pr) => pr.key === projectKey);
        if (!p) return;
        p.name = previousName;
        p.desc = previousDesc;
      }
    );
  }

  deleteOrLeaveProject(index: number) {
    const project = this.state.projects[index];
    if (!project) return;
    const projectKey = project.key;
    void this.withRollback(
      (d) => {
        if (d.projects.length < 2) return;
        const i = d.projects.findIndex((p) => p.key === projectKey);
        if (i < 0) return;
        if (d.focus.projectKey === projectKey) {
          d.focus = { projectKey: null, taskId: null, seconds: 0, running: false };
        }
        d.projects.splice(i, 1);
        if (d.activeProjectIndex >= d.projects.length) d.activeProjectIndex = 0;
        else if (i < d.activeProjectIndex) d.activeProjectIndex -= 1;
      },
      async () => {
        const serverId = await this.awaitProjectServerId(projectKey);
        if (project.own) await projectAPI.deleteProject(serverId);
        else await teamAPI.leaveProject(serverId);
      },
      (d) => {
        if (d.projects.some((p) => p.key === projectKey)) return;
        const at = Math.min(index, d.projects.length);
        d.projects.splice(at, 0, project);
        if (at <= d.activeProjectIndex) d.activeProjectIndex += 1;
      }
    );
  }

  setBoardFilter(filter: DemoState['boardFilter']) {
    this.update((d) => {
      d.boardFilter = filter;
    });
  }

  toggleActivityRail() {
    this.update((d) => {
      d.activityRailOpen = !d.activityRailOpen;
    });
  }

  // ---- tasks ----
  private logActivity(p: Project, person: PersonKey, verb: string, taskId: number, rest = '') {
    p.activity.unshift({ person, verb, taskId, rest, at: nowIso() });
  }

  createTask(projectIndex: number, column: Column, title: string): Task | null {
    const trimmed = title.trim();
    if (!trimmed) return null;
    const p = this.state.projects[projectIndex];
    if (!p) return null;
    const projectKey = p.key;
    let created: Task | null = null;
    // Negative, and never reused - a real task's own number (from the
    // server) is always positive, so this can never collide with one,
    // nor with another provisional task's, here or in another tab.
    const provisionalId = -(++this.tempTaskIdCounter);
    const clientId = makeClientId();
    this.update((d) => {
      const proj = d.projects[projectIndex];
      if (!proj) return;
      const task: Task = { id: provisionalId, c: column, t: trimmed, w: 'DU', p: 'Medium', e: '', n: '', cm: [], ck: [], due: null, ft: 0 };
      proj.tasks.unshift(task);
      this.logActivity(proj, 'DU', 'created', provisionalId);
      created = task;
    });
    // Registered up front, before the project's own real id is even known -
    // a move or edit fired right after this one needs this waiter to find,
    // not just whatever eventually gets set up once the network call below
    // actually goes out.
    if (!this.taskCuidWaiters.has(projectKey)) this.taskCuidWaiters.set(projectKey, new Map());
    const waiter = makePendingId();
    this.taskCuidWaiters.get(projectKey)!.set(provisionalId, waiter);
    this.pendingTaskCreatesByClientId.set(clientId, { projectKey, provisionalId });
    const abandon = () => {
      this.pendingTaskCreatesByClientId.delete(clientId);
      this.rejectTaskCuidWaiter(projectKey, provisionalId);
      this.update((d) => {
        const proj = d.projects[projectIndex];
        if (proj) proj.tasks = proj.tasks.filter((t) => t.id !== provisionalId);
      });
    };
    void (async () => {
      let serverProjectId: string;
      try {
        serverProjectId = await this.awaitProjectServerId(projectKey);
      } catch (err) {
        abandon();
        if (!(err instanceof UpstreamCreateFailedError)) say(apiErrorMessage(err));
        return;
      }
      const columnId = this.columnIdFor(serverProjectId, column);
      if (!columnId) {
        abandon();
        say("Couldn't find that column. Try again.");
        return;
      }
      try {
        const { task } = (await taskAPI.createTask({ title: trimmed, projectId: serverProjectId, columnId, clientId })) as {
          task: ServerTask;
        };
        this.settleCreatedTask(projectKey, clientId, task);
      } catch (err) {
        abandon();
        say(apiErrorMessage(err));
      }
    })();
    return created;
  }

  /**
   * Applies a just-created task's real id, the moment either createTask()'s
   * own HTTP response or the task-created echo for that same clientId
   * arrives - whichever of those two is second finds pendingTaskCreatesByClientId
   * already emptied by the first and does nothing further, so the id swap
   * and the alias only ever happen once. See onTaskUpserted() for the
   * other caller.
   */
  private settleCreatedTask(projectKey: string, clientId: string, serverTask: ServerTask) {
    this.registerTask(serverTask.projectId, serverTask.number, serverTask.id);
    const pending = this.pendingTaskCreatesByClientId.get(clientId);
    if (!pending) return;
    this.pendingTaskCreatesByClientId.delete(clientId);
    this.resolveTaskCuidWaiter(projectKey, pending.provisionalId, serverTask.id);
    if (serverTask.number !== pending.provisionalId) {
      if (!this.taskNumberAliases.has(projectKey)) this.taskNumberAliases.set(projectKey, new Map());
      this.taskNumberAliases.get(projectKey)!.set(pending.provisionalId, serverTask.number);
    }
    this.update((d) => {
      const proj = d.projects.find((pr) => pr.key === projectKey);
      const existing = proj?.tasks.find((t) => t.id === pending.provisionalId);
      if (existing) existing.id = serverTask.number;
      if (d.focus.projectKey === projectKey && d.focus.taskId === pending.provisionalId) d.focus.taskId = serverTask.number;
    });
  }

  /** Settles and forgets provisionalId's waiter, if createTask() (or the task-created echo beating it back) registered one - a no-op otherwise, so either arriving first is fine. */
  private resolveTaskCuidWaiter(projectKey: string, provisionalId: number, cuid: string) {
    const byTask = this.taskCuidWaiters.get(projectKey);
    const waiter = byTask?.get(provisionalId);
    if (!waiter) return;
    byTask!.delete(provisionalId);
    waiter.resolve(cuid);
  }

  private rejectTaskCuidWaiter(projectKey: string, provisionalId: number) {
    const byTask = this.taskCuidWaiters.get(projectKey);
    const waiter = byTask?.get(provisionalId);
    if (!waiter) return;
    byTask!.delete(provisionalId);
    waiter.reject(new UpstreamCreateFailedError());
  }

  private applyColumnChange(d: DemoState, p: Project, task: Task, toColumn: Column) {
    const from = task.c;
    if (toColumn === 2 && from !== 2) d.finishedHistory[13] += 1;
    if (from === 2 && toColumn !== 2) d.finishedHistory[13] = Math.max(0, d.finishedHistory[13] - 1);
    task.c = toColumn;
    if (from !== toColumn) {
      this.logActivity(p, 'DU', toColumn === 2 ? 'finished' : 'moved', task.id, toColumn === 2 ? '' : `to ${['To do', 'In progress', 'Done'][toColumn]}`);
    }
  }

  private taskCuid(projectKey: string, taskId: number): string | undefined {
    return this.taskCuidByNumber.get(projectKey)?.get(taskId);
  }

  /** taskId's current number, following however many times it's been renumbered since (createTask()'s provisional guess can differ from the server's own counter) - taskId itself whenever it was never renumbered. */
  currentTaskId(projectKey: string, taskId: number): number {
    let current = taskId;
    const seen = new Set([current]);
    for (;;) {
      const next = this.taskNumberAliases.get(projectKey)?.get(current);
      if (next == null || seen.has(next)) return current;
      current = next;
      seen.add(current);
    }
  }

  /** The real id a task's own createTask() needs the caller to wait for, if it's still in flight - resolves at once when it's already known, same as before. */
  private awaitTaskCuid(projectKey: string, taskId: number): Promise<string> {
    const currentId = this.currentTaskId(projectKey, taskId);
    const known = this.taskCuid(projectKey, currentId);
    if (known) return Promise.resolve(known);
    const waiter = this.taskCuidWaiters.get(projectKey)?.get(currentId);
    if (!waiter) return Promise.reject(new Error("That task hasn't finished saving yet. Try again."));
    return waiter.promise;
  }

  /** Same idea as awaitTaskCuid(), for a checklist step's own real id. */
  private awaitChecklistItemId(cuid: string, index: number): Promise<string> {
    const known = this.checklistItemIds.get(cuid)?.[index];
    if (known) return Promise.resolve(known);
    const waiter = this.checklistItemWaiters.get(cuid)?.get(index);
    if (!waiter) return Promise.reject(new Error("That checklist step hasn't finished saving yet. Try again."));
    return waiter.promise;
  }

  private resolveChecklistItemWaiter(cuid: string, index: number, itemId: string) {
    const byIndex = this.checklistItemWaiters.get(cuid);
    const waiter = byIndex?.get(index);
    if (!waiter) return;
    byIndex!.delete(index);
    waiter.resolve(itemId);
  }

  private rejectChecklistItemWaiter(cuid: string, index: number) {
    const byIndex = this.checklistItemWaiters.get(cuid);
    const waiter = byIndex?.get(index);
    if (!waiter) return;
    byIndex!.delete(index);
    waiter.reject(new UpstreamCreateFailedError());
  }

  /** A note's id is its own real id once saveNote()'s create resolves - until then, this is what a later edit/pin/delete on it needs to wait for. Passing through unchanged is correct whenever `id` was never a pending local one to begin with. */
  private awaitNoteServerId(id: string): Promise<string> {
    const alias = this.noteIdAliases.get(id);
    if (alias) return Promise.resolve(alias);
    const waiter = this.noteCreateWaiters.get(id);
    return waiter ? waiter.promise : Promise.resolve(id);
  }

  /** id's current real id, if id was ever a note's temporary local one - id itself otherwise (already real, or never a note at all). A form that opened on the temporary id uses this to find/display the note once it's swapped in under its real one. */
  getRealNoteId(id: string): string {
    return this.noteIdAliases.get(id) ?? id;
  }

  /** taskId's current number, if it's ever been renumbered since - for a still-open task panel to follow it without closing. */
  getRenumberedTaskId(projectKey: string, taskId: number): number {
    return this.currentTaskId(projectKey, taskId);
  }

  /** Same idea as awaitTaskCuid(), for a project's own real id. */
  private awaitProjectServerId(projectKey: string): Promise<string> {
    const known = this.projectIdByKey.get(projectKey);
    if (known) return Promise.resolve(known);
    const waiter = this.projectCreateWaiters.get(projectKey);
    if (!waiter) return Promise.reject(new Error("That project hasn't finished saving yet. Try again."));
    return waiter.promise;
  }

  /** Removes `task` from proj.tasks and puts it back in, in `toColumn`, right before whichever task currently has id `beforeTaskId` (or at the end, if none/not found) - the one piece of splice logic shared by a drag's optimistic move and its undo. */
  private spliceTaskIntoColumn(d: DemoState, proj: Project, task: Task, toColumn: Column, beforeTaskId: number | null) {
    this.applyColumnChange(d, proj, task, toColumn);
    proj.tasks = proj.tasks.filter((t) => t.id !== task.id);
    const at = beforeTaskId != null ? proj.tasks.findIndex((t) => t.id === beforeTaskId) : -1;
    if (at < 0) proj.tasks.push(task);
    else proj.tasks.splice(at, 0, task);
  }

  moveTaskViaDrag(projectIndex: number, taskId: number, toColumn: Column, beforeTaskId: number | null) {
    const p = this.state.projects[projectIndex];
    if (!p) return;
    const projectKey = p.key;
    const fromColumn = p.tasks.find((t) => t.id === taskId)?.c;
    // beforeTaskId is "whatever card should end up right after this drop"
    // (dragcontroller.ts reads it off the drop target's next sibling), but
    // the server's afterTaskId means the opposite - "place right after
    // this card" - so what the server needs is the id of whichever card
    // currently sits right before beforeTaskId in its column, not
    // beforeTaskId itself. No beforeTaskId at all means "drop at the very
    // end", which the server spells by omitting afterTaskId - undefined,
    // not null (null means "at the top"). This is the anchor TASK's own
    // (client-facing) id - its cuid may still be unknown if it's itself
    // still being created, so that lookup waits until the server call.
    let anchorId: number | null | undefined;
    if (beforeTaskId == null) {
      anchorId = undefined;
    } else {
      const columnTasks = p.tasks.filter((t) => t.c === toColumn && t.id !== taskId);
      const idx = columnTasks.findIndex((t) => t.id === beforeTaskId);
      const anchor = idx > 0 ? columnTasks[idx - 1] : null;
      anchorId = anchor ? anchor.id : null;
    }
    // The task right after this one, before the drag - undoing puts it
    // back in the same spot it started in, not wherever "the top" is.
    const fromColumnTasks = p.tasks.filter((t) => t.c === fromColumn);
    const myIndexInFromColumn = fromColumnTasks.findIndex((t) => t.id === taskId);
    const originalNextId =
      myIndexInFromColumn >= 0 && myIndexInFromColumn + 1 < fromColumnTasks.length
        ? fromColumnTasks[myIndexInFromColumn + 1].id
        : null;
    void this.withRollback(
      (d) => {
        const proj = d.projects.find((pr) => pr.key === projectKey);
        const task = proj?.tasks.find((t) => t.id === taskId);
        if (!proj || !task) return;
        this.spliceTaskIntoColumn(d, proj, task, toColumn, beforeTaskId);
      },
      async () => {
        const cuid = await this.awaitTaskCuid(projectKey, taskId);
        const serverProjectId = await this.awaitProjectServerId(projectKey);
        const columnId = this.columnIdFor(serverProjectId, toColumn);
        if (!columnId) throw new Error("Couldn't find that column. Try again.");
        const afterCuid = anchorId === undefined ? undefined : anchorId === null ? null : await this.awaitTaskCuid(projectKey, anchorId);
        await taskAPI.moveTaskTo(cuid, { columnId, afterTaskId: afterCuid });
      },
      (d) => {
        const proj = d.projects.find((pr) => pr.key === projectKey);
        const task = proj?.tasks.find((t) => t.id === taskId);
        if (!proj || !task || fromColumn == null) return;
        this.spliceTaskIntoColumn(d, proj, task, fromColumn, originalNextId ?? null);
      }
    );
  }

  setTaskColumn(projectIndex: number, taskId: number, toColumn: Column) {
    const p = this.state.projects[projectIndex];
    if (!p) return;
    const projectKey = p.key;
    const fromColumn = p.tasks.find((t) => t.id === taskId)?.c;
    void this.withRollback(
      (d) => {
        const proj = d.projects.find((pr) => pr.key === projectKey);
        const task = proj?.tasks.find((t) => t.id === taskId);
        if (!proj || !task) return;
        this.applyColumnChange(d, proj, task, toColumn);
      },
      async () => {
        const cuid = await this.awaitTaskCuid(projectKey, taskId);
        const serverProjectId = await this.awaitProjectServerId(projectKey);
        const columnId = this.columnIdFor(serverProjectId, toColumn);
        if (!columnId) throw new Error("Couldn't find that column. Try again.");
        await taskAPI.moveTaskTo(cuid, { columnId, afterTaskId: null });
      },
      (d) => {
        const proj = d.projects.find((pr) => pr.key === projectKey);
        const task = proj?.tasks.find((t) => t.id === taskId);
        if (!proj || !task || fromColumn == null) return;
        this.applyColumnChange(d, proj, task, fromColumn);
      }
    );
  }

  toggleChecklistItem(projectIndex: number, taskId: number, itemIndex: number) {
    const p = this.state.projects[projectIndex];
    if (!p) return;
    const projectKey = p.key;
    const nextDone = !p.tasks.find((t) => t.id === taskId)?.ck[itemIndex]?.[1];
    void this.withRollback(
      (d) => {
        const task = d.projects.find((pr) => pr.key === projectKey)?.tasks.find((t) => t.id === taskId);
        const item = task?.ck[itemIndex];
        if (item) item[1] = !item[1];
      },
      async () => {
        const cuid = await this.awaitTaskCuid(projectKey, taskId);
        const itemId = await this.awaitChecklistItemId(cuid, itemIndex);
        await taskAPI.setChecklistItemDone(cuid, itemId, nextDone);
      },
      (d) => {
        const task = d.projects.find((pr) => pr.key === projectKey)?.tasks.find((t) => t.id === taskId);
        const item = task?.ck[itemIndex];
        if (item) item[1] = !item[1];
      }
    );
  }

  addChecklistItem(projectIndex: number, taskId: number, text: string) {
    const trimmed = text.trim();
    if (!trimmed) return;
    const p = this.state.projects[projectIndex];
    if (!p) return;
    const projectKey = p.key;
    const uiIndex = p.tasks.find((t) => t.id === taskId)?.ck.length ?? 0;
    this.update((d) => {
      const task = d.projects[projectIndex]?.tasks.find((t) => t.id === taskId);
      if (!task) return;
      task.ck.push([trimmed, false]);
    });
    const removeOptimistic = () => {
      this.update((d) => {
        const task = d.projects[projectIndex]?.tasks.find((t) => t.id === taskId);
        if (task && task.ck[uiIndex]?.[0] === trimmed) task.ck.splice(uiIndex, 1);
      });
    };
    void (async () => {
      let cuid: string;
      try {
        cuid = await this.awaitTaskCuid(projectKey, taskId);
      } catch (err) {
        removeOptimistic();
        if (!(err instanceof UpstreamCreateFailedError)) say(apiErrorMessage(err));
        return;
      }
      // Capture this item's position now, before any further await - two
      // adds in quick succession would otherwise both resolve against "the
      // last placeholder", not necessarily their own.
      if (!this.checklistItemIds.has(cuid)) this.checklistItemIds.set(cuid, []);
      const ids = this.checklistItemIds.get(cuid)!;
      const index = ids.length;
      ids.push('');
      if (!this.checklistItemWaiters.has(cuid)) this.checklistItemWaiters.set(cuid, new Map());
      this.checklistItemWaiters.get(cuid)!.set(index, makePendingId());
      const clientId = makeClientId();
      this.pendingChecklistCreatesByClientId.set(clientId, { taskCuid: cuid, index });
      try {
        const { item } = await taskAPI.addChecklistItem(cuid, trimmed, clientId);
        // The live checklist-item-added echo of this exact item can beat
        // this very response back - settleCreatedChecklistItem() is a
        // no-op by then, matched (only) by clientId, not by "whichever
        // placeholder is still empty".
        this.settleCreatedChecklistItem(clientId, item);
      } catch (err) {
        this.pendingChecklistCreatesByClientId.delete(clientId);
        ids.splice(index, 1);
        this.rejectChecklistItemWaiter(cuid, index);
        removeOptimistic();
        say(apiErrorMessage(err));
      }
    })();
  }

  /** Same idea as settleCreatedTask(), for a checklist step - see onChecklistAdded() for the other caller. */
  private settleCreatedChecklistItem(clientId: string, item: { id: string; text: string; completed: boolean }) {
    const pending = this.pendingChecklistCreatesByClientId.get(clientId);
    if (!pending) return;
    this.pendingChecklistCreatesByClientId.delete(clientId);
    const ids = this.checklistItemIds.get(pending.taskCuid);
    if (ids && ids[pending.index] === '') {
      ids[pending.index] = item.id;
      this.resolveChecklistItemWaiter(pending.taskCuid, pending.index, item.id);
    }
  }

  addComment(projectIndex: number, taskId: number, text: string) {
    const trimmed = text.trim();
    if (!trimmed) return;
    const p = this.state.projects[projectIndex];
    if (!p) return;
    const projectKey = p.key;
    // Comments are only ever appended, by this or by onCommentAdded - so
    // the index this push lands on is stable even if someone else's
    // comment is appended after it while the request is in flight.
    const myIndex = p.tasks.find((t) => t.id === taskId)?.cm.length ?? 0;
    const clientId = makeClientId();
    this.pendingCommentClientIds.add(clientId);
    void this.withRollback(
      (d) => {
        const proj = d.projects.find((pr) => pr.key === projectKey);
        const task = proj?.tasks.find((t) => t.id === taskId);
        if (!proj || !task) return;
        task.cm.push(['DU', trimmed]);
        this.logActivity(proj, 'DU', 'commented on', taskId);
      },
      async () => {
        const cuid = await this.awaitTaskCuid(projectKey, taskId);
        await taskAPI.addComment(cuid, trimmed, clientId);
      },
      (d) => {
        this.pendingCommentClientIds.delete(clientId);
        const task = d.projects.find((pr) => pr.key === projectKey)?.tasks.find((t) => t.id === taskId);
        if (task?.cm[myIndex]?.[1] === trimmed) task.cm.splice(myIndex, 1);
      }
    );
  }

  updateTaskTitle(projectIndex: number, taskId: number, title: string) {
    const trimmed = title.trim();
    if (!trimmed) return;
    const p = this.state.projects[projectIndex];
    if (!p) return;
    const projectKey = p.key;
    const previous = p.tasks.find((t) => t.id === taskId)?.t;
    void this.withRollback(
      (d) => {
        const task = d.projects.find((pr) => pr.key === projectKey)?.tasks.find((t) => t.id === taskId);
        if (task) task.t = trimmed;
      },
      async () => {
        const cuid = await this.awaitTaskCuid(projectKey, taskId);
        await taskAPI.updateTask(cuid, { title: trimmed });
      },
      (d) => {
        const task = d.projects.find((pr) => pr.key === projectKey)?.tasks.find((t) => t.id === taskId);
        if (task && previous !== undefined) task.t = previous;
      }
    );
  }

  updateTaskDescription(projectIndex: number, taskId: number, description: string) {
    const p = this.state.projects[projectIndex];
    if (!p) return;
    const projectKey = p.key;
    const previous = p.tasks.find((t) => t.id === taskId)?.n;
    void this.withRollback(
      (d) => {
        const task = d.projects.find((pr) => pr.key === projectKey)?.tasks.find((t) => t.id === taskId);
        if (task) task.n = description;
      },
      async () => {
        const cuid = await this.awaitTaskCuid(projectKey, taskId);
        await taskAPI.updateTask(cuid, { description });
      },
      (d) => {
        const task = d.projects.find((pr) => pr.key === projectKey)?.tasks.find((t) => t.id === taskId);
        if (task && previous !== undefined) task.n = previous;
      }
    );
  }

  updateTaskStatus(projectIndex: number, taskId: number, column: Column) {
    this.setTaskColumn(projectIndex, taskId, column);
  }

  toggleTaskDone(projectIndex: number, taskId: number) {
    const task = this.state.projects[projectIndex]?.tasks.find((t) => t.id === taskId);
    if (!task) return;
    this.setTaskColumn(projectIndex, taskId, task.c === 2 ? 1 : 2);
  }

  updateTaskAssignee(projectIndex: number, taskId: number, who: PersonKey) {
    const p = this.state.projects[projectIndex];
    if (!p) return;
    const projectKey = p.key;
    const userId = this.userIdFor(who);
    const previous = p.tasks.find((t) => t.id === taskId)?.w;
    void this.withRollback(
      (d) => {
        const proj = d.projects.find((pr) => pr.key === projectKey);
        const task = proj?.tasks.find((t) => t.id === taskId);
        if (!proj || !task) return;
        task.w = who;
        this.logActivity(proj, 'DU', 'gave', taskId, `to ${who === 'DU' ? 'yourself' : d.people[who]?.name ?? who}`);
      },
      async () => {
        const cuid = await this.awaitTaskCuid(projectKey, taskId);
        await taskAPI.updateTask(cuid, { assigneeId: userId ?? null });
      },
      (d) => {
        const task = d.projects.find((pr) => pr.key === projectKey)?.tasks.find((t) => t.id === taskId);
        if (task && previous !== undefined) task.w = previous;
      }
    );
  }

  /**
   * "Suggest someone": the server's own /auto-assign route decides, from
   * real workload counts and never a Viewer (they can only look, never
   * work the task) - not the client guessing from whatever task list it
   * happens to already have loaded.
   */
  async suggestAssignee(projectIndex: number, taskId: number): Promise<{ message: string } | null> {
    const p = this.state.projects[projectIndex];
    if (!p) return null;
    const projectKey = p.key;
    try {
      const cuid = await this.awaitTaskCuid(projectKey, taskId);
      const { task: updated, message } = await taskAPI.autoAssign(cuid);
      this.update((d) => {
        const proj = d.projects.find((pr) => pr.key === projectKey);
        const task = proj?.tasks.find((t) => t.id === taskId);
        if (!task || !updated.assignee) return;
        this.ensurePerson(updated.assignee, d.people);
        task.w = this.personKeyFor(updated.assignee);
      });
      return { message };
    } catch (err) {
      return { message: apiErrorMessage(err) };
    }
  }

  updateTaskDue(projectIndex: number, taskId: number, due: string | null) {
    const p = this.state.projects[projectIndex];
    if (!p) return;
    const projectKey = p.key;
    const previous = p.tasks.find((t) => t.id === taskId)?.due;
    void this.withRollback(
      (d) => {
        const task = d.projects.find((pr) => pr.key === projectKey)?.tasks.find((t) => t.id === taskId);
        if (task) task.due = due;
      },
      async () => {
        const cuid = await this.awaitTaskCuid(projectKey, taskId);
        await taskAPI.updateTask(cuid, { dueDate: due });
      },
      (d) => {
        const task = d.projects.find((pr) => pr.key === projectKey)?.tasks.find((t) => t.id === taskId);
        if (task && previous !== undefined) task.due = previous;
      }
    );
  }

  updateTaskPriority(projectIndex: number, taskId: number, priority: Priority) {
    const p = this.state.projects[projectIndex];
    if (!p) return;
    const projectKey = p.key;
    const previous = p.tasks.find((t) => t.id === taskId)?.p;
    void this.withRollback(
      (d) => {
        const task = d.projects.find((pr) => pr.key === projectKey)?.tasks.find((t) => t.id === taskId);
        if (task) task.p = priority;
      },
      async () => {
        const cuid = await this.awaitTaskCuid(projectKey, taskId);
        await taskAPI.updateTask(cuid, { priority: PRIORITY_TO_SERVER[priority] });
      },
      (d) => {
        const task = d.projects.find((pr) => pr.key === projectKey)?.tasks.find((t) => t.id === taskId);
        if (task && previous !== undefined) task.p = previous;
      }
    );
  }

  updateTaskEstimate(projectIndex: number, taskId: number, estimate: string) {
    const p = this.state.projects[projectIndex];
    if (!p) return;
    const projectKey = p.key;
    const minutes = parseEstimateMinutes(estimate);
    const previous = p.tasks.find((t) => t.id === taskId)?.e;
    void this.withRollback(
      (d) => {
        const task = d.projects.find((pr) => pr.key === projectKey)?.tasks.find((t) => t.id === taskId);
        if (task) task.e = estimate;
      },
      async () => {
        const cuid = await this.awaitTaskCuid(projectKey, taskId);
        await taskAPI.updateTask(cuid, { estimatedMinutes: minutes ?? null });
      },
      (d) => {
        const task = d.projects.find((pr) => pr.key === projectKey)?.tasks.find((t) => t.id === taskId);
        if (task && previous !== undefined) task.e = previous;
      }
    );
  }

  deleteTask(projectIndex: number, taskId: number) {
    const p = this.state.projects[projectIndex];
    if (!p) return;
    const projectKey = p.key;
    const removedIndex = p.tasks.findIndex((t) => t.id === taskId);
    const removedTask = p.tasks[removedIndex];
    void this.withRollback(
      (d) => {
        const proj = d.projects.find((pr) => pr.key === projectKey);
        if (!proj) return;
        if (d.focus.projectKey === proj.key && d.focus.taskId === taskId) {
          d.focus = { projectKey: null, taskId: null, seconds: 0, running: false };
        }
        proj.tasks = proj.tasks.filter((t) => t.id !== taskId);
      },
      async () => {
        const cuid = await this.awaitTaskCuid(projectKey, taskId);
        await taskAPI.deleteTask(cuid);
      },
      (d) => {
        const proj = d.projects.find((pr) => pr.key === projectKey);
        if (!proj || !removedTask || proj.tasks.some((t) => t.id === taskId)) return;
        const at = Math.min(removedIndex, proj.tasks.length);
        proj.tasks.splice(at, 0, removedTask);
      }
    );
  }

  // ---- GitHub ----
  connectRepo(projectIndex: number, repo: string) {
    this.update((d) => {
      const p = d.projects[projectIndex];
      if (p) p.repo = repo;
    });
  }

  disconnectRepo(projectIndex: number) {
    this.update((d) => {
      const p = d.projects[projectIndex];
      if (p) delete p.repo;
    });
  }

  commit(projectIndex: number, message: string, person: PersonKey = 'DU'): { taskId: number; finished: boolean } | null {
    let result: { taskId: number; finished: boolean } | null = null;
    this.update((d) => {
      const p = d.projects[projectIndex];
      if (!p) return;
      const chars = '0123456789abcdef';
      let hash = '';
      for (let i = 0; i < 7; i++) hash += chars[Math.floor(Math.random() * 16)];
      const pattern = /\b(?:(close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+)?([A-Z]{2,5})-(\d+)\b/gi;
      for (const match of Array.from(message.matchAll(pattern))) {
        const done = !!match[1];
        const key = match[2].toUpperCase();
        const id = Number(match[3]);
        if (key !== p.key) continue;
        const task = p.tasks.find((t) => t.id === id);
        if (!task) continue;
        task.gh = task.gh ?? [];
        task.gh.unshift([hash, message, person]);
        const movesToDone = done && task.c !== 2;
        this.logActivity(p, person, movesToDone ? 'finished' : 'committed to', id, movesToDone ? 'with a commit' : '');
        if (movesToDone) {
          d.finishedHistory[13] += 1;
          task.c = 2;
        }
        result = { taskId: id, finished: movesToDone };
      }
    });
    return result;
  }

  // ---- focus ----
  setFocusTask(projectKey: string | null, taskId: number | null) {
    this.update((d) => {
      d.focus = { projectKey, taskId, seconds: 0, running: false };
    });
  }

  toggleFocusRunning() {
    const d = this.state;
    if (!d.focus.taskId || !d.focus.projectKey) return;
    const project = d.projects.find((p) => p.key === d.focus.projectKey);
    if (!project) return;
    const projectKey = project.key;
    const taskId = d.focus.taskId;
    const wasRunning = d.focus.running;
    this.update((draft) => {
      draft.focus.running = !draft.focus.running;
    });
    if (wasRunning) {
      void this.withActiveFocusSessionId((sessionId) => sessionAPI.pauseSession(sessionId));
      return;
    }
    if (this.activeFocusSessionId || this.focusSessionWaiter) {
      // Either already running, or a start from a prior quick
      // pause-then-resume is still in flight - wait for that same
      // session instead of starting a second one.
      void this.withActiveFocusSessionId((sessionId) => sessionAPI.resumeSession(sessionId));
      return;
    }
    const waiter = makePendingId();
    this.focusSessionWaiter = waiter;
    void (async () => {
      let serverProjectId: string;
      let cuid: string;
      try {
        [serverProjectId, cuid] = await Promise.all([this.awaitProjectServerId(projectKey), this.awaitTaskCuid(projectKey, taskId)]);
      } catch (err) {
        this.focusSessionWaiter = null;
        waiter.reject(new UpstreamCreateFailedError());
        this.update((draft) => {
          draft.focus.running = false;
        });
        if (!(err instanceof UpstreamCreateFailedError)) say(apiErrorMessage(err));
        return;
      }
      try {
        const { session } = (await sessionAPI.startSession({ duration: 24 * 60 * 60, projectId: serverProjectId, taskId: cuid })) as {
          session: ServerSession;
        };
        this.activeFocusSessionId = session.id;
        this.focusSessionWaiter = null;
        waiter.resolve(session.id);
      } catch (err) {
        this.focusSessionWaiter = null;
        waiter.reject(new UpstreamCreateFailedError());
        say(apiErrorMessage(err));
      }
    })();
  }

  /** Runs `fn` against the active focus session's real id, waiting for a start still in flight instead of silently skipping - a no-op if that start already failed (already announced by toggleFocusRunning() itself). */
  private async withActiveFocusSessionId(fn: (sessionId: string) => Promise<unknown>) {
    let sessionId = this.activeFocusSessionId;
    if (!sessionId && this.focusSessionWaiter) {
      try {
        sessionId = await this.focusSessionWaiter.promise;
      } catch {
        return;
      }
    }
    if (!sessionId) return;
    await fn(sessionId).catch((err) => say(apiErrorMessage(err)));
  }

  tickFocus() {
    this.update((d) => {
      if (d.focus.running) d.focus.seconds += 1;
    });
  }

  finishFocus() {
    const sessionId = this.activeFocusSessionId;
    const waiter = this.focusSessionWaiter;
    this.activeFocusSessionId = null;
    this.focusSessionWaiter = null;
    this.update((d) => {
      if (d.focus.running) d.focus.running = false;
      if (d.focus.seconds < 30 || !d.focus.projectKey || d.focus.taskId == null) {
        d.focus.seconds = 0;
        return;
      }
      const minutes = Math.max(1, Math.round(d.focus.seconds / 60));
      const p = d.projects.find((proj) => proj.key === d.focus.projectKey);
      const task = p?.tasks.find((t) => t.id === d.focus.taskId);
      if (task) task.ft = (task.ft || 0) + minutes;
      d.focusHistory[13] += minutes;
      d.focus.seconds = 0;
    });
    if (sessionId) {
      void sessionAPI.completeSession(sessionId, {}).catch((err) => say(apiErrorMessage(err)));
    } else if (waiter) {
      // The session's own start was still in flight - complete it as
      // soon as that resolves instead of losing the time logged.
      void waiter.promise
        .then((id) => sessionAPI.completeSession(id, {}))
        .catch((err) => {
          if (!(err instanceof UpstreamCreateFailedError)) say(apiErrorMessage(err));
        });
    }
  }

  // ---- notes ----
  saveNote(note: Partial<Note> & { id?: string }) {
    if (note.id) {
      // note.id can be a form's stale copy of a temporary id whose create
      // already resolved (its waiter is long gone by then) - the alias
      // map still has it, forever, so this always finds the note under
      // whatever id it currently has in d.notes.
      const id = this.noteIdAliases.get(note.id) ?? note.id;
      const previous = this.state.notes.find((n) => n.id === id);
      const previousFields = previous ? { ...previous } : undefined;
      void this.withRollback(
        (d) => {
          const existing = d.notes.find((n) => n.id === id);
          if (existing) Object.assign(existing, note, { id: existing.id });
        },
        async () => {
          const realId = await this.awaitNoteServerId(id);
          await notesAPI.updateNote(realId, {
            title: note.t,
            content: note.b,
            tags: note.g != null ? [note.g].filter(Boolean) : undefined,
            isPinned: note.pinned,
            color: note.c != null ? NOTE_COLOR_HEX(note.c) : undefined,
            isPrivate: note.pv,
          });
        },
        (d) => {
          const existing = d.notes.find((n) => n.id === id);
          if (existing && previousFields) Object.assign(existing, previousFields);
        }
      );
      return;
    }
    const created: Note = {
      id: localId('n'),
      t: note.t?.trim() || 'Untitled',
      b: note.b?.trim() || '',
      g: (note.g || '').replace(/[#\s]/g, ''),
      c: note.c ?? 0,
      pv: !!note.pv,
      pinned: false,
      createdAt: nowIso(),
    };
    this.update((d) => {
      d.notes.unshift(created);
    });
    const waiter = makePendingId();
    this.noteCreateWaiters.set(created.id, waiter);
    void (async () => {
      const myProjectKey = this.state.projects[this.state.activeProjectIndex]?.key;
      let serverProjectId: string | undefined;
      if (!created.pv && myProjectKey) {
        try {
          serverProjectId = await this.awaitProjectServerId(myProjectKey);
        } catch {
          serverProjectId = undefined;
        }
      }
      try {
        const { note: saved } = await notesAPI.createNote({
          title: created.t,
          content: created.b,
          color: NOTE_COLOR_HEX(created.c),
          projectId: serverProjectId,
          isPrivate: created.pv,
        });
        this.noteCreateWaiters.delete(created.id);
        this.noteIdAliases.set(created.id, saved.id);
        waiter.resolve(saved.id);
        if (created.g) await notesAPI.updateNote(saved.id, { tags: [created.g] }).catch(() => {});
        this.update((d) => {
          const existing = d.notes.find((n) => n.id === created.id);
          if (existing) existing.id = saved.id;
        });
      } catch (err) {
        this.noteCreateWaiters.delete(created.id);
        waiter.reject(new UpstreamCreateFailedError());
        this.update((d) => {
          d.notes = d.notes.filter((n) => n.id !== created.id);
        });
        say(apiErrorMessage(err));
      }
    })();
  }

  deleteNote(id: string) {
    const currentId = this.noteIdAliases.get(id) ?? id;
    const removedIndex = this.state.notes.findIndex((n) => n.id === currentId);
    const removedNote = this.state.notes[removedIndex];
    void this.withRollback(
      (d) => {
        d.notes = d.notes.filter((n) => n.id !== currentId);
      },
      async () => {
        const realId = await this.awaitNoteServerId(id);
        await notesAPI.deleteNote(realId);
      },
      (d) => {
        if (!removedNote || d.notes.some((n) => n.id === currentId)) return;
        d.notes.splice(Math.min(removedIndex, d.notes.length), 0, removedNote);
      }
    );
  }

  togglePinNote(id: string) {
    const currentId = this.noteIdAliases.get(id) ?? id;
    const next = !this.state.notes.find((n) => n.id === currentId)?.pinned;
    void this.withRollback(
      (d) => {
        const n = d.notes.find((n) => n.id === currentId);
        if (n) n.pinned = !n.pinned;
      },
      async () => {
        const realId = await this.awaitNoteServerId(id);
        await notesAPI.updateNote(realId, { isPinned: next });
      },
      (d) => {
        const n = d.notes.find((n) => n.id === currentId);
        if (n) n.pinned = !n.pinned;
      }
    );
  }

  // ---- notifications ----
  markNotificationRead(id: string) {
    this.update((d) => {
      const n = d.notifications.find((x) => x.id === id);
      if (n) n.unread = false;
    });
    void notificationsAPI.markAsRead(id).catch(() => {});
  }

  markAllNotificationsRead() {
    this.update((d) => {
      d.notifications.forEach((n) => (n.unread = false));
    });
    void notificationsAPI.markAllAsRead().catch(() => {});
  }

  acceptInvite(id: string) {
    const dataInvitationId = this.pendingInvitationIdFor(id);
    this.update((d) => {
      const n = d.notifications.find((x) => x.id === id);
      if (!n || !n.invite) return;
      n.unread = false;
      n.invite.resolution = 'Joining...';
    });
    if (!dataInvitationId) return;
    void teamAPI
      .acceptInvitation(dataInvitationId)
      .then(async () => {
        await this.loadAll();
      })
      .catch((err: unknown) => {
        this.update((d) => {
          const n = d.notifications.find((x) => x.id === id);
          if (n?.invite) n.invite.resolution = undefined;
        });
        say(apiErrorMessage(err));
      });
  }

  declineInvite(id: string) {
    const dataInvitationId = this.pendingInvitationIdFor(id);
    this.update((d) => {
      const n = d.notifications.find((x) => x.id === id);
      if (!n || !n.invite) return;
      n.unread = false;
      n.invite.resolution = 'Declined.';
    });
    if (dataInvitationId) void teamAPI.declineInvitation(dataInvitationId).catch((err) => say(apiErrorMessage(err)));
  }

  private rawNotificationData = new Map<string, ServerNotificationData>();

  private pendingInvitationIdFor(notificationId: string): string | undefined {
    return this.rawNotificationData.get(notificationId)?.invitationId;
  }

  // ---- team ----
  setRole(projectIndex: number, person: PersonKey, role: Role) {
    const p = this.state.projects[projectIndex];
    if (!p) return;
    const projectKey = p.key;
    const userId = this.userIdFor(person);
    const previousRole = p.roles[person];
    void this.withRollback(
      (d) => {
        const proj = d.projects.find((pr) => pr.key === projectKey);
        if (proj) proj.roles[person] = role;
      },
      async () => {
        const serverProjectId = await this.awaitProjectServerId(projectKey);
        if (userId) await teamAPI.setMemberRole(serverProjectId, userId, ROLE_TO_SERVER[role]);
      },
      (d) => {
        const proj = d.projects.find((pr) => pr.key === projectKey);
        if (proj && previousRole) proj.roles[person] = previousRole;
      }
    );
  }

  removePerson(projectIndex: number, person: PersonKey) {
    const p = this.state.projects[projectIndex];
    if (!p) return;
    const projectKey = p.key;
    const userId = this.userIdFor(person);
    const reassignedTaskIds = p.tasks.filter((t) => t.w === person).map((t) => t.id);
    void this.withRollback(
      (d) => {
        const proj = d.projects.find((pr) => pr.key === projectKey);
        if (!proj) return;
        proj.who = proj.who.filter((w) => w !== person);
        proj.tasks.forEach((t) => {
          if (t.w === person) t.w = 'DU';
        });
      },
      async () => {
        const serverProjectId = await this.awaitProjectServerId(projectKey);
        if (userId) await teamAPI.removeMember(serverProjectId, userId);
      },
      (d) => {
        const proj = d.projects.find((pr) => pr.key === projectKey);
        if (!proj) return;
        if (!proj.who.includes(person)) proj.who.push(person);
        proj.tasks.forEach((t) => {
          if (reassignedTaskIds.includes(t.id) && t.w === 'DU') t.w = person;
        });
      }
    );
  }

  invite(projectIndex: number, email: string, role: Role) {
    const p = this.state.projects[projectIndex];
    if (!p || p.invites.some((inv) => inv[0] === email)) return;
    const projectKey = p.key;
    this.update((d) => {
      const proj = d.projects[projectIndex];
      if (!proj || proj.invites.some((inv) => inv[0] === email)) return;
      proj.invites.push([email, role]);
    });
    void (async () => {
      let serverProjectId: string;
      try {
        serverProjectId = await this.awaitProjectServerId(projectKey);
      } catch (err) {
        this.update((d) => {
          const proj = d.projects[projectIndex];
          if (proj) proj.invites = proj.invites.filter((inv) => inv[0] !== email);
        });
        if (!(err instanceof UpstreamCreateFailedError)) say(apiErrorMessage(err));
        return;
      }
      try {
        const { token } = await teamAPI.sendInvitation(serverProjectId, { email, role: ROLE_TO_SERVER[role] });
        this.update((d) => {
          d.lastInviteLink = `${window.location.origin}/invite/${token}`;
        });
        const { invitations } = await teamAPI.getProjectInvitations(serverProjectId).catch(() => ({ invitations: [] }));
        const ids = new Map<string, string>();
        for (const inv of invitations || []) ids.set(inv.email, inv.id);
        this.invitationIds.set(projectKey, ids);
      } catch (err) {
        this.update((d) => {
          const proj = d.projects[projectIndex];
          if (proj) proj.invites = proj.invites.filter((inv) => inv[0] !== email);
        });
        say(apiErrorMessage(err));
      }
    })();
  }

  cancelInvite(projectIndex: number, email: string) {
    const p = this.state.projects[projectIndex];
    if (!p) return;
    const projectKey = p.key;
    const invitationId = this.invitationIds.get(projectKey)?.get(email);
    const removedInvite = p.invites.find((inv) => inv[0] === email);
    void this.withRollback(
      (d) => {
        const proj = d.projects.find((pr) => pr.key === projectKey);
        if (proj) proj.invites = proj.invites.filter((inv) => inv[0] !== email);
      },
      async () => {
        const serverProjectId = await this.awaitProjectServerId(projectKey);
        if (invitationId) await teamAPI.cancelInvitation(serverProjectId, invitationId);
      },
      (d) => {
        const proj = d.projects.find((pr) => pr.key === projectKey);
        if (proj && removedInvite && !proj.invites.some((inv) => inv[0] === email)) proj.invites.push(removedInvite);
      }
    );
  }

  // ---- settings / profile ----
  /** Returns the saved state on success, null if the server refused it (already toasted by withRollback) - lets the caller skip its own "Saved" when nothing actually saved. */
  saveProfile(patch: Partial<DemoState['me']>, currentPassword?: string): Promise<DemoState['me'] | null> {
    const previous = { ...this.state.me };
    const previousPersonDU = this.state.people.DU;
    return this.withRollback(
      (d) => {
        Object.assign(d.me, patch);
        const initials = ((d.me.first[0] || '') + (d.me.last[0] || '')).toUpperCase();
        d.me.initials = initials || d.me.initials;
        d.people.DU = { name: `${d.me.first} ${d.me.last}`.trim(), color: d.me.color };
      },
      async () => {
        await userAPI.updateProfile({
          firstName: patch.first,
          lastName: patch.last,
          username: patch.username,
          email: patch.email,
          avatarColor: patch.color,
          currentPassword,
        });
        return this.state.me;
      },
      (d) => {
        d.me = previous;
        d.people.DU = previousPersonDU;
      }
    );
  }

  setDeskTheme(theme: DemoState['settings']['deskTheme']) {
    this.update((d) => {
      d.settings.deskTheme = theme;
    });
    void userAPI.updateProfile({ chosenDesk: theme }).catch((err) => say(apiErrorMessage(err)));
  }

  setReducedMotion(value: boolean) {
    this.update((d) => {
      d.settings.reducedMotion = value;
    });
    void userAPI.updateProfile({ reducedMotion: value }).catch((err) => say(apiErrorMessage(err)));
  }

  setSignedIn(value: boolean) {
    this.update((d) => {
      d.signedIn = value;
    });
  }

  resetDemo() {
    this.loadPromise = null;
    void this.ensureLoaded();
  }

  // ---- realtime handlers ----
  // Doesn't log an activity entry for someone else's create/move: the
  // task-created/task-updated/task-moved payloads don't carry who made the
  // change, and guessing wrong would be worse than the rail just not
  // showing it until the next load - unlike comment-added, which does
  // carry its author.
  private onTaskUpserted(serverTask: ServerTask) {
    const key = this.keyForProjectId(serverTask.projectId);
    if (!key) return;
    const projectIndex = this.state.projects.findIndex((p) => p.key === key);
    if (projectIndex < 0) return;
    this.update((d) => {
      const proj = d.projects[projectIndex];
      const existing = proj.tasks.find((t) => t.id === serverTask.number);
      const mapped = this.mapTask(serverTask, serverTask.projectId, d.people);
      let task: Task;
      if (existing) {
        Object.assign(existing, mapped, { cm: existing.cm, ck: existing.ck, ft: existing.ft });
        task = existing;
      } else {
        // Matched only by the clientId this exact create sent, never by
        // "the oldest task still waiting" - a task-created event for
        // someone else's concurrent create (or this account's own, from
        // another tab) carries a clientId this tab never registered (or
        // none at all), so it falls straight through to the plain `else`
        // below instead of stealing this tab's own pending slot.
        const clientId = serverTask.clientId;
        const pending = clientId ? this.pendingTaskCreatesByClientId.get(clientId) : undefined;
        const optimistic = pending ? proj.tasks.find((t) => t.id === pending.provisionalId) : undefined;
        if (pending && optimistic) {
          this.pendingTaskCreatesByClientId.delete(clientId!);
          optimistic.id = mapped.id;
          if (d.focus.projectKey === proj.key && d.focus.taskId === pending.provisionalId) d.focus.taskId = mapped.id;
          task = optimistic;
          // This echo can beat createTask()'s own response back - resolve
          // the same waiter it would have, so a change made right after
          // creating this task doesn't wait for a response that already
          // arrived under a different name.
          this.resolveTaskCuidWaiter(key, pending.provisionalId, serverTask.id);
          // And register the renumber alias right here too, in the same
          // update() as the id change itself - otherwise, whenever this
          // echo is what actually renumbers the task (it can arrive well
          // before createTask()'s own, slower response does), anything
          // still looking the task up by its old number - a still-open
          // panel included - would find neither the old id (gone from
          // state) nor an alias to the new one, for however long it takes
          // that slower response to show up and set it instead.
          if (pending.provisionalId !== mapped.id) {
            if (!this.taskNumberAliases.has(key)) this.taskNumberAliases.set(key, new Map());
            this.taskNumberAliases.get(key)!.set(pending.provisionalId, mapped.id);
          }
        } else {
          task = mapped;
        }
        proj.seq = Math.max(proj.seq, mapped.id);
      }
      proj.tasks = proj.tasks.filter((t) => t !== task);
      this.insertTaskInOrder(proj, task, serverTask.id);
    });
  }

  /**
   * Puts `task` into proj.tasks (already removed from it by the caller) at
   * the spot its server-confirmed position says it belongs, relative to
   * whichever of its new column's siblings also have a known position -
   * the client's own Task has no position field, order is just array
   * order, so this is the only place that order gets corrected for a
   * create/update/move that didn't originate from this client's own
   * optimistic update. Also what lets the dragger's own optimistic guess
   * self-correct on the rare occasion it was slightly off.
   */
  private insertTaskInOrder(proj: Project, task: Task, cuid: string) {
    const myPos = this.taskPositionByCuid.get(cuid);
    if (myPos == null) {
      proj.tasks.unshift(task);
      return;
    }
    const nextSibling = proj.tasks.find((t) => {
      if (t.c !== task.c) return false;
      const sibCuid = this.taskCuid(proj.key, t.id);
      const sibPos = sibCuid ? this.taskPositionByCuid.get(sibCuid) : undefined;
      return sibPos != null && sibPos > myPos;
    });
    if (!nextSibling) proj.tasks.push(task);
    else proj.tasks.splice(proj.tasks.indexOf(nextSibling), 0, task);
  }

  private onTaskDeleted(taskCuid: string) {
    const loc = this.taskLocation.get(taskCuid);
    if (!loc) return;
    const key = this.keyForProjectId(loc.projectId);
    const projectIndex = this.state.projects.findIndex((p) => p.key === key);
    if (projectIndex < 0) return;
    this.update((d) => {
      const proj = d.projects[projectIndex];
      proj.tasks = proj.tasks.filter((t) => t.id !== loc.number);
    });
  }

  private onCommentAdded(taskCuid: string, comment: ServerComment) {
    const loc = this.taskLocation.get(taskCuid);
    if (!loc) return;
    const key = this.keyForProjectId(loc.projectId);
    const projectIndex = this.state.projects.findIndex((p) => p.key === key);
    if (projectIndex < 0) return;
    // addComment() already pushed my own comment onto task.cm
    // optimistically, in THIS tab, before even sending the request - a
    // clientId match means this echo is confirming exactly that one. Its
    // absence means someone else's comment, or this account's own from a
    // different tab - either way, never shown here yet, so it still has
    // to be appended below (never skipped just because comment.author is
    // me - that's also true of my other tab's own comments).
    if (comment.clientId && this.pendingCommentClientIds.delete(comment.clientId)) return;
    this.update((d) => {
      const proj = d.projects[projectIndex];
      const task = proj.tasks.find((t) => t.id === loc.number);
      if (!task) return;
      this.ensurePerson(comment.author, d.people);
      const person = this.personKeyFor(comment.author);
      task.cm.push([person, comment.content]);
      this.logActivity(proj, person, 'commented on', loc.number);
    });
  }

  private onChecklistAdded(taskCuid: string, item: ServerChecklistItem) {
    const loc = this.taskLocation.get(taskCuid);
    if (!loc) return;
    const key = this.keyForProjectId(loc.projectId);
    const projectIndex = this.state.projects.findIndex((p) => p.key === key);
    if (projectIndex < 0) return;
    const ids = this.checklistItemIds.get(taskCuid) ?? [];
    if (ids.includes(item.id)) return;
    // Matched only by the clientId this tab's own addChecklistItem() call
    // sent, never by "whichever placeholder is still empty" - this live
    // echo can beat that call's own response back, but someone else's
    // concurrent add (or this account's own, from another tab) carries a
    // clientId this tab never registered (or none at all), and must be
    // appended as a brand new step below instead of stealing this tab's
    // own pending slot.
    const clientId = item.clientId;
    const pending = clientId ? this.pendingChecklistCreatesByClientId.get(clientId) : undefined;
    if (clientId && pending && ids[pending.index] === '') {
      this.pendingChecklistCreatesByClientId.delete(clientId);
      ids[pending.index] = item.id;
      this.checklistItemIds.set(taskCuid, ids);
      this.resolveChecklistItemWaiter(taskCuid, pending.index, item.id);
      return;
    }
    ids.push(item.id);
    this.checklistItemIds.set(taskCuid, ids);
    this.update((d) => {
      const task = d.projects[projectIndex].tasks.find((t) => t.id === loc.number);
      if (task) task.ck.push([item.text, item.completed]);
    });
  }

  private onChecklistUpdated(taskCuid: string, item: ServerChecklistItem) {
    const loc = this.taskLocation.get(taskCuid);
    if (!loc) return;
    const key = this.keyForProjectId(loc.projectId);
    const projectIndex = this.state.projects.findIndex((p) => p.key === key);
    if (projectIndex < 0) return;
    const ids = this.checklistItemIds.get(taskCuid) ?? [];
    const idx = ids.indexOf(item.id);
    if (idx < 0) return;
    this.update((d) => {
      const task = d.projects[projectIndex].tasks.find((t) => t.id === loc.number);
      if (task?.ck[idx]) task.ck[idx] = [item.text, item.completed];
    });
  }

  private onChecklistDeleted(taskCuid: string, itemId: string) {
    const loc = this.taskLocation.get(taskCuid);
    if (!loc) return;
    const key = this.keyForProjectId(loc.projectId);
    const projectIndex = this.state.projects.findIndex((p) => p.key === key);
    if (projectIndex < 0) return;
    const ids = this.checklistItemIds.get(taskCuid) ?? [];
    const idx = ids.indexOf(itemId);
    if (idx < 0) return;
    ids.splice(idx, 1);
    this.update((d) => {
      const task = d.projects[projectIndex].tasks.find((t) => t.id === loc.number);
      if (task) task.ck.splice(idx, 1);
    });
  }

  /** Shared by the initial load, every connect/disconnect response, and the live socket update - one mapping, so the board never shows a stale shape of "connected" in just one of those paths. */
  private applyGithubStatus(project: Project, status: { connected: boolean; repositoryFullName?: string; accessLost?: boolean; lastCheckedAt?: string | null; recentCommits?: GithubRecentCommit[] }) {
    if (!status.connected) {
      delete project.repo;
      delete project.githubAccessLost;
      delete project.githubCheckedAt;
      delete project.githubCommits;
      return;
    }
    project.repo = status.repositoryFullName;
    project.githubAccessLost = !!status.accessLost;
    project.githubCheckedAt = status.lastCheckedAt ?? null;
    project.githubCommits = status.recentCommits ?? [];
  }

  private onGithubStatusUpdated(projectId: string, status: Parameters<ServerStore['applyGithubStatus']>[1]) {
    const key = this.keyForProjectId(projectId);
    const projectIndex = this.state.projects.findIndex((p) => p.key === key);
    if (projectIndex < 0) return;
    this.update((d) => this.applyGithubStatus(d.projects[projectIndex], status));
  }

  async startGithubConnect(projectKey: string): Promise<{ authorizeUrl: string }> {
    const serverId = await this.awaitProjectServerId(projectKey);
    return githubAPI.connectStart(serverId);
  }

  async pickGithubRepo(projectKey: string, pickToken: string, repositoryId: number): Promise<void> {
    const serverId = await this.awaitProjectServerId(projectKey);
    const status = await githubAPI.connectFinish(serverId, pickToken, repositoryId);
    this.update((d) => {
      const project = d.projects.find((p) => p.key === projectKey);
      if (project) this.applyGithubStatus(project, status);
    });
  }

  async disconnectGithub(projectKey: string): Promise<void> {
    const serverId = await this.awaitProjectServerId(projectKey);
    await githubAPI.disconnect(serverId);
    this.update((d) => {
      const project = d.projects.find((p) => p.key === projectKey);
      if (project) this.applyGithubStatus(project, { connected: false });
    });
  }

  private onProjectUpdated(serverProject: ServerProject) {
    const key = this.keyForProjectId(serverProject.id);
    const projectIndex = this.state.projects.findIndex((p) => p.key === key);
    if (projectIndex < 0) return;
    this.update((d) => {
      const proj = d.projects[projectIndex];
      proj.name = serverProject.name;
      proj.desc = serverProject.description ?? '';
    });
  }

  private onMemberJoined(projectId: string, member: { user: ServerUser; role: string }) {
    const key = this.keyForProjectId(projectId);
    const projectIndex = this.state.projects.findIndex((p) => p.key === key);
    if (projectIndex < 0) return;
    this.update((d) => {
      const proj = d.projects[projectIndex];
      this.ensurePerson(member.user, d.people);
      const person = this.personKeyFor(member.user);
      if (!proj.who.includes(person)) proj.who.push(person);
      proj.roles[person] = ROLE_TO_DEMO[member.role] ?? 'Member';
    });
  }

  /**
   * This project is gone for me specifically - I was removed from it, or
   * its owner deleted it. member-removed (below) also fires for this same
   * event, but only to whoever is still a member; this is the one the
   * person it happened to actually receives (see team.routes.ts/
   * projects.routes.ts - kickFromProject() takes their socket out of the
   * project's own room first, same reasoning as A2's teardown()).
   */
  private onProjectGoneForMe(projectId: string, reason: string) {
    const key = this.keyForProjectId(projectId);
    const projectIndex = this.state.projects.findIndex((p) => p.key === key);
    if (projectIndex < 0) return;
    this.update((d) => {
      if (d.focus.projectKey === d.projects[projectIndex].key) {
        d.focus = { projectKey: null, taskId: null, seconds: 0, running: false };
      }
      d.projects.splice(projectIndex, 1);
      if (d.activeProjectIndex >= d.projects.length) d.activeProjectIndex = Math.max(0, d.projects.length - 1);
      else if (projectIndex < d.activeProjectIndex) d.activeProjectIndex -= 1;
    });
    say(reason);
  }

  private onMemberRemoved(projectId: string, userId: string) {
    const key = this.keyForProjectId(projectId);
    const projectIndex = this.state.projects.findIndex((p) => p.key === key);
    if (projectIndex < 0) return;
    const person = this.userIdByPersonKeyLookup(userId);
    if (!person) return;
    this.update((d) => {
      const proj = d.projects[projectIndex];
      proj.who = proj.who.filter((w) => w !== person);
    });
  }

  private onMemberRoleUpdated(projectId: string, userId: string, role: string) {
    const key = this.keyForProjectId(projectId);
    const projectIndex = this.state.projects.findIndex((p) => p.key === key);
    if (projectIndex < 0) return;
    const person = this.userIdByPersonKeyLookup(userId);
    if (!person) return;
    this.update((d) => {
      const proj = d.projects[projectIndex];
      proj.roles[person] = ROLE_TO_DEMO[role] ?? 'Member';
    });
  }

  private userIdByPersonKeyLookup(userId: string): PersonKey | undefined {
    if (userId === this.meUserId) return 'DU';
    let found: PersonKey | undefined;
    this.userIdByPersonKey.forEach((id, key) => {
      if (id === userId) found = key;
    });
    return found;
  }

  private onNotificationCreated(n: ServerNotification) {
    this.update((d) => {
      d.notifications.unshift(this.mapNotification(n));
    });
  }
}

async function fetchActivity(projectId: string): Promise<ServerActivity[]> {
  const { activities } = await projectAPI.getActivity(projectId);
  return activities || [];
}

/**
 * Project.key is unique per owner on the server, not across everyone who
 * can see it - someone who owns "FT" and is also a member of someone
 * else's "FT" sees both in the same list. Picks a display key for every
 * project in that list: the plain key normally, or key + a short slice
 * of that project's own id for every project in a colliding group, so
 * the one place this is genuinely ambiguous (two of *this* person's own
 * projects sharing a key) is resolved once, up front, rather than left
 * for every lookup downstream to get wrong.
 */
function displayKeysFor(projects: ServerProject[]): Map<string, string> {
  const byRawKey = new Map<string, ServerProject[]>();
  for (const p of projects) {
    const list = byRawKey.get(p.key) ?? [];
    list.push(p);
    byRawKey.set(p.key, list);
  }
  const result = new Map<string, string>();
  byRawKey.forEach((list) => {
    for (const p of list) {
      result.set(p.id, list.length > 1 ? `${p.key}-${p.id.slice(-5)}` : p.key);
    }
  });
  return result;
}

const NOTE_PALETTE = ['#fdd14b', '#f3b9a0', '#b5cfa0', '#c9b2e6', '#f3e7d3'];
function NOTE_COLOR_INDEX(hex: string): number {
  const idx = NOTE_PALETTE.indexOf(hex);
  return idx >= 0 ? idx : 0;
}
function NOTE_COLOR_HEX(index: number): string {
  return NOTE_PALETTE[index] ?? NOTE_PALETTE[0];
}

function elapsedSecondsFromSession(session: ServerSession): number {
  const startedAt = new Date(session.startedAt).getTime();
  const pausedMs = session.pausedMs || 0;
  const pausedSince = session.status === 'PAUSED' && session.pausedAt ? Date.now() - new Date(session.pausedAt).getTime() : 0;
  const elapsedMs = Date.now() - startedAt - pausedMs - pausedSince;
  return Math.max(0, Math.floor(elapsedMs / 1000));
}

let singleton: ServerStore | null = null;

export function getServerStore(): ServerStore {
  if (!singleton) singleton = new ServerStore();
  return singleton;
}

/**
 * Drops this browser tab's store entirely - the next getServerStore()
 * call builds a brand new one. Without this, signing out and someone
 * else signing in on the same page (no refresh) would keep reading the
 * first person's projects forever, since the module-level singleton
 * above is otherwise never replaced.
 */
export function resetServerStore() {
  singleton?.teardown();
  singleton = null;
}

export type { ServerStore };
