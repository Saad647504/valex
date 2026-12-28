import { buildSeedState } from './seed';
import type {
  ChecklistItem,
  Column,
  DemoState,
  Note,
  PersonKey,
  Priority,
  Project,
  Role,
  Task,
} from './types';

const STORAGE_KEY = 'valex-demo-v1';
const CHANNEL_NAME = 'valex-demo-sync';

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

function commitSha(): string {
  const chars = '0123456789abcdef';
  let out = '';
  for (let i = 0; i < 7; i++) out += chars[Math.floor(Math.random() * 16)];
  return out;
}

class DemoStore {
  private state: DemoState;
  private listeners = new Set<() => void>();
  private channel: BroadcastChannel | null = null;
  private storageOk = true;
  private hydrated = false;

  constructor() {
    // Always starts from the deterministic seed, on the server and on the
    // client's first (hydration-matching) render. hydrateFromStorage() swaps
    // in whatever this browser actually saved, but only after mount, so the
    // first client render never disagrees with the server-rendered HTML.
    this.state = buildSeedState();
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      this.channel = new BroadcastChannel(CHANNEL_NAME);
      this.channel.onmessage = (ev) => {
        if (ev.data === 'updated') {
          const loaded = this.load();
          if (loaded) {
            this.state = loaded;
            this.emit();
          }
        }
      };
    }
  }

  /** Call once, from a client-side effect, after the first render has committed. */
  hydrateFromStorage() {
    if (this.hydrated) return;
    this.hydrated = true;
    const loaded = this.load();
    if (loaded) {
      this.state = loaded;
      this.emit();
    }
  }

  // Nothing to retry - the demo's data is synchronous and local. Exists
  // only so screens that call it don't need to know which store they got
  // (ServerStore's own version actually re-fetches).
  retryLoad() {}

  private load(): DemoState | null {
    if (typeof window === 'undefined') return null;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      return JSON.parse(raw) as DemoState;
    } catch {
      return null;
    }
  }

  private persist() {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      this.storageOk = true;
    } catch {
      this.storageOk = false; // works for the rest of the tab session even if storage is blocked
    }
    this.channel?.postMessage('updated');
  }

  private emit() {
    this.listeners.forEach((l) => l());
  }

  private update(mutate: (draft: DemoState) => void) {
    const draft = clone(this.state);
    mutate(draft);
    this.state = draft;
    this.persist();
    this.emit();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): DemoState => this.state;

  isStorageAvailable(): boolean {
    return this.storageOk;
  }

  /** There's no real backend project behind a demo one. */
  getRealProjectId(_key: string): string | undefined {
    return undefined;
  }

  /** Same as getRealProjectId - never arrives, since there's nothing to wait for. */
  async awaitRealProjectId(_key: string): Promise<string> {
    throw new Error('The demo has no real backend project.');
  }

  /** The demo has no temporary/real id split - every id is already final. */
  getRealNoteId(id: string): string {
    return id;
  }

  /** The demo never renumbers a task. */
  getRenumberedTaskId(_projectKey: string, taskId: number): number {
    return taskId;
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
      const base = (name.split(/\s+/).map((x) => x[0]).join('') + name.toUpperCase().replace(/[^A-Z]/g, ''))
        .toUpperCase()
        .replace(/[^A-Z]/g, '')
        .slice(0, 2) || 'PR';
      let key = base;
      while (d.projects.some((p) => p.key === key)) key = key[0] + String.fromCharCode(65 + Math.floor(Math.random() * 26));
      d.projects.push({ key, name, desc, own: true, who: ['DU'], roles: { DU: 'Admin' }, invites: [], tasks: [], activity: [], seq: 0 });
      d.activeProjectIndex = d.projects.length - 1;
      d.boardFilter = 'all';
    });
  }

  renameProject(index: number, name: string, desc: string) {
    this.update((d) => {
      const p = d.projects[index];
      if (!p) return;
      p.name = name;
      p.desc = desc;
    });
  }

  deleteOrLeaveProject(index: number) {
    this.update((d) => {
      if (d.projects.length < 2) return;
      if (d.focus.projectKey === d.projects[index].key) {
        d.focus = { projectKey: null, taskId: null, seconds: 0, running: false };
      }
      d.projects.splice(index, 1);
      if (d.activeProjectIndex >= d.projects.length) d.activeProjectIndex = 0;
      else if (index < d.activeProjectIndex) d.activeProjectIndex -= 1;
    });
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
  private nextTaskId(p: Project): number {
    p.seq = Math.max(p.seq || 0, 0, ...p.tasks.map((t) => t.id)) + 1;
    return p.seq;
  }

  private logActivity(p: Project, person: PersonKey, verb: string, taskId: number, rest = '') {
    p.activity.unshift({ person, verb, taskId, rest, at: nowIso() });
  }

  createTask(projectIndex: number, column: Column, title: string): Task | null {
    const trimmed = title.trim();
    if (!trimmed) return null;
    let created: Task | null = null;
    this.update((d) => {
      const p = d.projects[projectIndex];
      if (!p) return;
      const id = this.nextTaskId(p);
      const task: Task = { id, c: column, t: trimmed, w: 'DU', p: 'Medium', e: '1 h', n: '', cm: [], ck: [], due: null, ft: 0 };
      p.tasks.unshift(task);
      if (column === 2) d.finishedHistory[13] += 1;
      this.logActivity(p, 'DU', 'created', id);
      created = task;
    });
    return created;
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

  /** Dragging a card both changes its column and repositions it among its new siblings. */
  moveTaskViaDrag(projectIndex: number, taskId: number, toColumn: Column, beforeTaskId: number | null) {
    this.update((d) => {
      const p = d.projects[projectIndex];
      const task = p?.tasks.find((t) => t.id === taskId);
      if (!p || !task) return;
      this.applyColumnChange(d, p, task, toColumn);
      p.tasks = p.tasks.filter((t) => t.id !== taskId);
      const at = beforeTaskId != null ? p.tasks.findIndex((t) => t.id === beforeTaskId) : -1;
      if (at < 0) p.tasks.push(task);
      else p.tasks.splice(at, 0, task);
    });
  }

  /**
   * Every other way to change a task's column (the status dropdown, arrow keys,
   * the quick-done checkbox, a "fixes FT-14" commit) just flips the column -
   * the task's position in the project's task order never changes, same as
   * the preview, where only a drag ever calls T.splice.
   */
  setTaskColumn(projectIndex: number, taskId: number, toColumn: Column) {
    this.update((d) => {
      const p = d.projects[projectIndex];
      const task = p?.tasks.find((t) => t.id === taskId);
      if (!p || !task) return;
      this.applyColumnChange(d, p, task, toColumn);
    });
  }

  toggleChecklistItem(projectIndex: number, taskId: number, itemIndex: number) {
    this.update((d) => {
      const task = d.projects[projectIndex]?.tasks.find((t) => t.id === taskId);
      const item = task?.ck[itemIndex];
      if (!item) return;
      item[1] = !item[1];
    });
  }

  addChecklistItem(projectIndex: number, taskId: number, text: string) {
    const trimmed = text.trim();
    if (!trimmed) return;
    this.update((d) => {
      const task = d.projects[projectIndex]?.tasks.find((t) => t.id === taskId);
      if (!task) return;
      const item: ChecklistItem = [trimmed, false];
      task.ck.push(item);
    });
  }

  addComment(projectIndex: number, taskId: number, text: string) {
    const trimmed = text.trim();
    if (!trimmed) return;
    this.update((d) => {
      const p = d.projects[projectIndex];
      const task = p?.tasks.find((t) => t.id === taskId);
      if (!p || !task) return;
      task.cm.push(['DU', trimmed]);
      this.logActivity(p, 'DU', 'commented on', taskId);
    });
  }

  updateTaskTitle(projectIndex: number, taskId: number, title: string) {
    this.update((d) => {
      const task = d.projects[projectIndex]?.tasks.find((t) => t.id === taskId);
      if (!task) return;
      const trimmed = title.trim();
      if (trimmed) task.t = trimmed;
    });
  }

  updateTaskDescription(projectIndex: number, taskId: number, description: string) {
    this.update((d) => {
      const task = d.projects[projectIndex]?.tasks.find((t) => t.id === taskId);
      if (task) task.n = description;
    });
  }

  updateTaskStatus(projectIndex: number, taskId: number, column: Column) {
    this.setTaskColumn(projectIndex, taskId, column);
  }

  /** The small checkmark bubble on a card: done <-> in progress. */
  toggleTaskDone(projectIndex: number, taskId: number) {
    const task = this.state.projects[projectIndex]?.tasks.find((t) => t.id === taskId);
    if (!task) return;
    this.setTaskColumn(projectIndex, taskId, task.c === 2 ? 1 : 2);
  }

  updateTaskAssignee(projectIndex: number, taskId: number, who: PersonKey) {
    this.update((d) => {
      const p = d.projects[projectIndex];
      const task = p?.tasks.find((t) => t.id === taskId);
      if (!p || !task) return;
      task.w = who;
      this.logActivity(p, 'DU', 'gave', taskId, `to ${who === 'DU' ? 'yourself' : d.people[who]?.name ?? who}`);
    });
  }

  /** "Suggest someone": whoever has the fewest open tasks, never a Viewer - they can only look, never work the task. */
  async suggestAssignee(projectIndex: number, taskId: number): Promise<{ message: string } | null> {
    const p = this.state.projects[projectIndex];
    if (!p) return null;
    const candidates = p.who.filter((w) => p.roles[w] !== 'Viewer');
    const counts = candidates.map((w) => [w, p.tasks.filter((t) => t.w === w && t.c < 2).length] as const);
    counts.sort((a, b) => a[1] - b[1]);
    const [person, count] = counts[0] ?? (['DU', 0] as const);
    this.updateTaskAssignee(projectIndex, taskId, person);
    const name = person === 'DU' ? 'you' : this.state.people[person]?.name ?? person;
    const reason = count === 0 ? 'with nothing else open right now' : `with the fewest open tasks (${count})`;
    return { message: `Suggested ${name}, ${reason}.` };
  }

  updateTaskDue(projectIndex: number, taskId: number, due: string | null) {
    this.update((d) => {
      const task = d.projects[projectIndex]?.tasks.find((t) => t.id === taskId);
      if (task) task.due = due;
    });
  }

  updateTaskPriority(projectIndex: number, taskId: number, priority: Priority) {
    this.update((d) => {
      const task = d.projects[projectIndex]?.tasks.find((t) => t.id === taskId);
      if (task) task.p = priority;
    });
  }

  updateTaskEstimate(projectIndex: number, taskId: number, estimate: string) {
    this.update((d) => {
      const task = d.projects[projectIndex]?.tasks.find((t) => t.id === taskId);
      if (task) task.e = estimate;
    });
  }

  deleteTask(projectIndex: number, taskId: number) {
    this.update((d) => {
      const p = d.projects[projectIndex];
      if (!p) return;
      if (d.focus.projectKey === p.key && d.focus.taskId === taskId) {
        d.focus = { projectKey: null, taskId: null, seconds: 0, running: false };
      }
      p.tasks = p.tasks.filter((t) => t.id !== taskId);
    });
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

  /** Parses task references like "fixes FT-14" out of a commit message and applies them. */
  commit(projectIndex: number, message: string, person: PersonKey = 'DU'): { taskId: number; finished: boolean } | null {
    let result: { taskId: number; finished: boolean } | null = null;
    this.update((d) => {
      const p = d.projects[projectIndex];
      if (!p) return;
      const hash = commitSha();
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
    this.update((d) => {
      if (!d.focus.taskId) return;
      d.focus.running = !d.focus.running;
    });
  }

  tickFocus() {
    this.update((d) => {
      if (d.focus.running) d.focus.seconds += 1;
    });
  }

  /** Saves elapsed focus time (30s minimum) back onto the task and today's history. */
  finishFocus() {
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
  }

  // ---- notes ----
  saveNote(note: Partial<Note> & { id?: string }) {
    this.update((d) => {
      if (note.id) {
        const existing = d.notes.find((n) => n.id === note.id);
        if (existing) Object.assign(existing, note);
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
      d.notes.unshift(created);
    });
  }

  deleteNote(id: string) {
    this.update((d) => {
      d.notes = d.notes.filter((n) => n.id !== id);
    });
  }

  togglePinNote(id: string) {
    this.update((d) => {
      const n = d.notes.find((n) => n.id === id);
      if (n) n.pinned = !n.pinned;
    });
  }

  // ---- notifications ----
  markNotificationRead(id: string) {
    this.update((d) => {
      const n = d.notifications.find((x) => x.id === id);
      if (n) n.unread = false;
    });
  }

  markAllNotificationsRead() {
    this.update((d) => {
      d.notifications.forEach((n) => (n.unread = false));
    });
  }

  acceptInvite(id: string) {
    this.update((d) => {
      const n = d.notifications.find((x) => x.id === id);
      if (!n || !n.invite) return;
      n.unread = false;
      n.invite.resolution = `You joined ${n.invite.projectName}.`;
      d.projects.push({ ...clone(n.invite.projectSeed), seq: n.invite.projectSeed.seq ?? 0 } as Project);
    });
  }

  declineInvite(id: string) {
    this.update((d) => {
      const n = d.notifications.find((x) => x.id === id);
      if (!n || !n.invite) return;
      n.unread = false;
      n.invite.resolution = 'Declined.';
    });
  }

  // ---- team ----
  setRole(projectIndex: number, person: PersonKey, role: Role) {
    this.update((d) => {
      const p = d.projects[projectIndex];
      if (p) p.roles[person] = role;
    });
  }

  removePerson(projectIndex: number, person: PersonKey) {
    this.update((d) => {
      const p = d.projects[projectIndex];
      if (!p) return;
      p.who = p.who.filter((w) => w !== person);
      p.tasks.forEach((t) => {
        if (t.w === person) t.w = 'DU';
      });
    });
  }

  invite(projectIndex: number, email: string, role: Role) {
    this.update((d) => {
      const p = d.projects[projectIndex];
      if (!p || p.invites.some((inv) => inv[0] === email)) return;
      p.invites.push([email, role]);
      // No real link in the demo - a plausible-looking placeholder is
      // enough for "Copy invite link" to have something to show/copy.
      d.lastInviteLink = `${typeof window !== 'undefined' ? window.location.origin : ''}/invite/demo-${localId('')}`;
    });
  }

  cancelInvite(projectIndex: number, email: string) {
    this.update((d) => {
      const p = d.projects[projectIndex];
      if (p) p.invites = p.invites.filter((inv) => inv[0] !== email);
    });
  }

  // ---- settings / profile ----
  // currentPassword is accepted (and ignored) only so the real-backed
  // ServerStore's own saveProfile can share one call shape with this one -
  // the demo has no password or server round-trip to refuse anything with.
  async saveProfile(patch: Partial<DemoState['me']>, _currentPassword?: string): Promise<DemoState['me'] | null> {
    this.update((d) => {
      Object.assign(d.me, patch);
      const initials = ((d.me.first[0] || '') + (d.me.last[0] || '')).toUpperCase();
      d.me.initials = initials || d.me.initials;
      d.people.DU = { name: `${d.me.first} ${d.me.last}`.trim(), color: d.me.color };
    });
    return this.state.me;
  }

  setDeskTheme(theme: DemoState['settings']['deskTheme']) {
    this.update((d) => {
      d.settings.deskTheme = theme;
    });
  }

  setReducedMotion(value: boolean) {
    this.update((d) => {
      d.settings.reducedMotion = value;
    });
  }

  setSignedIn(value: boolean) {
    this.update((d) => {
      d.signedIn = value;
    });
  }

  resetDemo() {
    this.update((d) => {
      Object.assign(d, buildSeedState());
    });
  }
}

let singleton: DemoStore | null = null;

export function getDemoStore(): DemoStore {
  if (!singleton) singleton = new DemoStore();
  return singleton;
}

export type { DemoStore };
