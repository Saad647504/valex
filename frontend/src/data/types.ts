/**
 * The one interface every screen reads and writes through (BUILD.md point 4).
 * Shapes mirror design-kit/preview's own model (T/PJ/N/NT/W/ME/F/FOC/FIN) so the
 * ported UI code can stay faithful to the preview. Dates are stored as absolute
 * ISO strings computed at creation time, never as "days from now" snapshots, so
 * relative labels ("Tomorrow", "3 days ago") stay correct no matter when the
 * browser opens the demo again.
 */

export type PersonKey = string;
export type Role = 'Admin' | 'Member' | 'Viewer';
export type Priority = 'Low' | 'Medium' | 'High' | 'Urgent';
export type Column = 0 | 1 | 2; // To do / In progress / Done

export interface Person {
  name: string;
  color: string;
}

export type ChecklistItem = [text: string, done: boolean];
export type Comment = [person: PersonKey, text: string];
export type CommitRef = [hash: string, message: string, person: PersonKey];
export type Invite = [email: string, role: Role];

export interface Task {
  id: number;
  c: Column;
  t: string;
  w: PersonKey;
  p: Priority;
  e: string; // estimate label, e.g. "2 h"
  n: string; // description
  cm: Comment[];
  ck: ChecklistItem[];
  due: string | null; // ISO date, or null for "No date"
  ft: number; // focus minutes already logged on this task
  gh?: CommitRef[];
}

export interface ActivityEntry {
  person: PersonKey;
  verb: string;
  taskId: number;
  rest: string;
  at: string; // ISO datetime
}

export interface Project {
  key: string;
  name: string;
  desc: string;
  own: boolean;
  who: PersonKey[];
  repo?: string;
  roles: Partial<Record<PersonKey, Role>>;
  invites: Invite[];
  tasks: Task[];
  activity: ActivityEntry[];
  seq: number;
}

export interface Note {
  id: string;
  t: string;
  b: string;
  g: string; // tag
  c: number; // paper color index
  pv: boolean; // private (not shared with team)
  pinned: boolean; // kept at the top of the wall - added beyond the preview, BUILD.md point 6
  createdAt: string;
}

export interface Notification {
  id: string;
  unread: boolean;
  person: PersonKey;
  headline: string;
  detail?: string;
  at: string; // ISO datetime
  taskId?: number;
  projectKeyForTask?: string;
  invite?: { projectName: string; projectSeed: Omit<Project, 'seq'> & { seq?: number }; resolution?: string };
}

export interface FocusState {
  projectKey: string | null;
  taskId: number | null;
  seconds: number;
  running: boolean;
}

export interface Profile {
  first: string;
  last: string;
  username: string;
  email: string;
  color: string;
  initials: string;
}

export interface Settings {
  deskTheme: 'A' | 'B' | 'C';
  reducedMotion: boolean;
}

export interface DemoState {
  people: Record<PersonKey, Person>;
  me: Profile;
  projects: Project[];
  activeProjectIndex: number;
  notes: Note[];
  notifications: Notification[];
  focus: FocusState;
  focusHistory: number[]; // minutes of focus per day, last 14 days, oldest first
  finishedHistory: number[]; // tasks finished per day, last 14 days, oldest first
  settings: Settings;
  boardFilter: 'all' | 'mine' | 'high';
  activityRailOpen: boolean;
  signedIn: boolean;
  // Set right after invite() succeeds, so the team screen can offer "Copy
  // invite link" - BUILD.md point 6: there's no email service, so this is
  // the only way the inviter hands the link over.
  lastInviteLink: string | null;
  // Only ServerStore ever sets this to anything other than 'loaded' - the
  // demo store's data is synchronous, so there's nothing to wait on or
  // fail. Screens that care whether an empty projects[] means "genuinely
  // no projects" versus "still loading" or "failed to load" (BUILD.md's
  // new point 7/8) read this instead of guessing from projects.length.
  loadStatus?: 'loading' | 'loaded' | 'failed';
}
