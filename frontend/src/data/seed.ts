import type { DemoState, Project, Task, Note, Notification } from './types';

function isoDateOffset(days: number | null): string | null {
  if (days == null) return null;
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function minutesAgo(m: number): string {
  return new Date(Date.now() - m * 60000).toISOString();
}

function daysAgoAt(days: number, hour: number, minute: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}

type SeedTaskRow = [
  c: 0 | 1 | 2,
  t: string,
  w: string,
  p: 'Low' | 'Medium' | 'High' | 'Urgent',
  e: string,
  id: number,
  dueOffset: number | null,
  n: string,
  cm: [string, string][],
  ckTexts: string[],
  doneCount: number,
  ft?: number,
];

function buildTasks(rows: SeedTaskRow[]): Task[] {
  return rows.map(([c, t, w, p, e, id, dueOffset, n, cm, ckTexts, doneCount, ft]) => ({
    c,
    t,
    w,
    p,
    e,
    id,
    due: isoDateOffset(dueOffset),
    n,
    cm,
    ft: ft || 0,
    ck: ckTexts.map((text, i) => [text, i < doneCount]),
  }));
}

type SimpleSeedRow = [
  c: 0 | 1 | 2,
  t: string,
  w: string,
  p: 'Low' | 'Medium' | 'High' | 'Urgent',
  e: string,
  dueOffset: number | null,
  ckTexts?: string[],
  doneCount?: number,
];

function buildSimpleTasks(rows: SimpleSeedRow[], startId = 1): Task[] {
  return rows.map(([c, t, w, p, e, dueOffset, ckTexts = [], doneCount = 0], i) => ({
    c,
    t,
    w,
    p,
    e,
    id: startId + i,
    due: isoDateOffset(dueOffset),
    n: '',
    cm: [],
    ft: 0,
    ck: ckTexts.map((text, j) => [text, j < doneCount]),
  }));
}

export function buildSeedState(): DemoState {
  const flightTasks = buildTasks([
    [0, 'Draw flight paths', 'AK', 'High', '4 h', 18, 5, 'Show where each plane has been in the last hour.', [], ['Store positions', 'Draw the line', 'Fade old points'], 0],
    [0, 'Altitude filter', 'JP', 'Medium', '2 h', 21, 7, 'Low, cruising or everything.', [], ['Add the slider', 'Remember the choice'], 0],
    [0, 'Cache aircraft photos', 'LS', 'Medium', '3 h', 23, 10, '', [], ['Pick one size', 'Set an expiry', 'Measure again'], 0],
    [0, 'Handle lost signal', 'DU', 'Low', '1 h', 26, 12, 'Dim planes we stop hearing from.', [], ['Dim the plane', 'Remove it after a minute'], 0],
    [1, 'Fix mobile navigation', 'MC', 'High', '2 h', 14, 1, 'The menu clips on screens under 375 px. Keep the close button visible.', [['MC', 'Ready to test.'], ['JP', 'Can you check landscape too?']], ['Reproduce on phones', 'Update the layout', 'Test on small screens'], 2, 46],
    [1, 'Decode live positions', 'DU', 'Medium', '2 h', 16, 4, 'Turn raw ADS-B messages into a latitude and a longitude.', [['AK', 'Test messages are in the repo.']], ['Read the message', 'Verify the checksum', 'Work out the position'], 1, 35],
    [1, 'Airport search', 'LS', 'Low', '2 h', 17, 4, '', [], ['Load the list', 'Match by code'], 1],
    [2, 'Show live map', 'AK', 'Medium', '2 h', 11, -3, '', [], ['Map tiles', 'Plane icons', 'Refresh each second'], 3, 80],
    [2, 'Connect the antenna', 'JP', 'High', '4 h', 12, -2, '', [], ['Install the driver', 'Tune to 1090 MHz', 'Save raw data'], 3, 150],
    [2, 'Set up database', 'MC', 'Medium', '1 h', 13, -1, '', [], ['Tables', 'Indexes'], 2, 40],
  ]);
  const t14 = flightTasks.find((k) => k.id === 14);
  if (t14) t14.gh = [['a41f0c2', 'FT-14 keep the close button visible', 'MC']];
  const t16 = flightTasks.find((k) => k.id === 16);
  if (t16) t16.gh = [['7be20d9', 'FT-16 read raw messages', 'DU'], ['19c4e7a', 'FT-16 add test messages', 'DU']];
  const t12 = flightTasks.find((k) => k.id === 12);
  if (t12) t12.gh = [['e03b5f1', 'Fixes FT-12, antenna is live', 'JP']];

  const flightTracker: Project = {
    key: 'FT',
    name: 'Flight Tracker',
    desc: 'A live map of planes, decoded from radio signals.',
    own: true,
    who: ['DU', 'MC', 'JP', 'AK', 'LS'],
    repo: 'valex-demo/flight-tracker',
    roles: { DU: 'Admin', MC: 'Member', JP: 'Member', AK: 'Admin', LS: 'Member' },
    invites: [],
    tasks: flightTasks,
    activity: [
      { person: 'JP', verb: 'commented on', taskId: 14, rest: '', at: minutesAgo(12) },
      { person: 'MC', verb: 'moved', taskId: 14, rest: 'to In progress', at: minutesAgo(55) },
      { person: 'DU', verb: 'assigned', taskId: 14, rest: 'to Maya Chen', at: minutesAgo(87) },
      { person: 'LS', verb: 'moved', taskId: 17, rest: 'to In progress', at: minutesAgo(99) },
    ],
    seq: 26,
  };

  const weatherStation: Project = {
    key: 'WS',
    name: 'Weather Station',
    desc: 'Sensors on a roof, readings on a web page.',
    own: true,
    who: ['DU', 'MC', 'JP'],
    roles: { DU: 'Admin', MC: 'Member', JP: 'Member' },
    invites: [],
    tasks: buildSimpleTasks([
      [0, 'Calibrate wind sensor', 'DU', 'Urgent', '2 h', 1],
      [0, 'Add battery warning', 'JP', 'Medium', '2 h', 5],
      [0, 'Write setup guide', 'MC', 'Low', '3 h', 7],
      [1, 'Test rain sensor', 'DU', 'High', '2 h', 0, ['Dry', 'Light rain', 'Heavy rain'], 1],
      [1, 'Chart the last 24 hours', 'MC', 'Medium', '3 h', 2],
      [2, 'Send readings over Wi-Fi', 'MC', 'High', '4 h', -4],
      [2, 'Solder the board', 'JP', 'Medium', '1 h', -6],
    ]),
    activity: [
      { person: 'DU', verb: 'moved', taskId: 4, rest: 'to In progress', at: minutesAgo(77) },
      { person: 'MC', verb: 'finished', taskId: 6, rest: '', at: minutesAgo(108) },
    ],
    seq: 7,
  };

  const notes: Note[] = [
    { id: 'n1', t: 'Menu clips on small phones', b: 'The close button disappears under 375 px.', g: 'mobile', c: 0, pv: false, pinned: true, createdAt: daysAgoAt(1, 9, 20) },
    { id: 'n2', t: 'Roof checklist', b: 'Bring the ladder, spare screws and the multimeter. Check the seal twice.', g: 'roof', c: 0, pv: false, pinned: false, createdAt: daysAgoAt(2, 14, 5) },
    { id: 'n3', t: 'Ask Sarah about API limits', b: 'Confirm the rate limit for the public tier before we document it.', g: 'api', c: 1, pv: true, pinned: false, createdAt: daysAgoAt(3, 10, 40) },
    { id: 'n4', t: 'Darker plane icons', b: 'They are hard to see over water. Try a thicker outline.', g: 'map', c: 2, pv: false, pinned: false, createdAt: daysAgoAt(4, 16, 0) },
    { id: 'n5', t: 'Standup follow-ups', b: 'Jordan and Maya test the new antenna together.', g: '', c: 4, pv: false, pinned: false, createdAt: daysAgoAt(5, 9, 0) },
  ];

  const notifications: Notification[] = [
    { id: 'nt1', unread: true, person: 'JP', headline: 'commented on FT-14', detail: 'Can you check landscape too?', at: minutesAgo(12), taskId: 14, projectKeyForTask: 'FT' },
    {
      id: 'nt2',
      unread: true,
      person: 'AK',
      headline: 'invited you to Robot Arm',
      detail: 'A small arm that sorts parts by color.',
      at: minutesAgo(31),
      invite: {
        projectName: 'Robot Arm',
        projectSeed: {
          key: 'RA',
          name: 'Robot Arm',
          desc: 'A small arm that sorts parts by color.',
          own: false,
          who: ['AK', 'DU', 'LS'],
          roles: { AK: 'Admin', DU: 'Member', LS: 'Member' },
          invites: [],
          tasks: buildSimpleTasks([
            [0, 'Print the gripper', 'DU', 'Medium', '1 h', 3],
            [1, 'Tune the motors', 'LS', 'High', '2 h', 2],
            [2, 'Choose the camera', 'AK', 'Medium', '1 h', -1],
          ]),
          activity: [{ person: 'AK', verb: 'finished', taskId: 3, rest: '', at: minutesAgo(119) }],
        },
      },
    },
    { id: 'nt3', unread: true, person: 'MC', headline: 'moved FT-14 to In progress', at: minutesAgo(55), taskId: 14, projectKeyForTask: 'FT' },
    { id: 'nt4', unread: false, person: 'JP', headline: 'finished FT-12', at: daysAgoAt(1, 11, 0), taskId: 12, projectKeyForTask: 'FT' },
    { id: 'nt5', unread: false, person: 'LS', headline: 'gave you FT-26', detail: 'Handle lost signal', at: daysAgoAt(1, 8, 30), taskId: 26, projectKeyForTask: 'FT' },
  ];

  return {
    people: {
      DU: { name: 'Demo User', color: '#c9b2e6' },
      MC: { name: 'Maya Chen', color: '#b5cfa0' },
      JP: { name: 'Jordan Park', color: '#f3b9a0' },
      AK: { name: 'Avery Kim', color: '#fdd257' },
      LS: { name: 'Lena Sun', color: '#a9cfe0' },
    },
    me: { first: 'Demo', last: 'User', username: 'demo', email: 'demo@valex.app', color: '#c9b2e6', initials: 'DU' },
    projects: [flightTracker, weatherStation],
    activeProjectIndex: 0,
    notes,
    notifications,
    focus: { projectKey: 'FT', taskId: 16, seconds: 1122, running: false },
    focusHistory: [45, 60, 0, 90, 30, 75, 50, 25, 80, 55, 0, 95, 70, 60],
    finishedHistory: [1, 0, 0, 2, 1, 1, 0, 1, 2, 0, 0, 1, 1, 0],
    settings: { deskTheme: 'B', reducedMotion: false },
    boardFilter: 'all',
    activityRailOpen: true,
    signedIn: false,
    lastInviteLink: null,
  };
}

export const NOTE_COLORS = ['#fdd14b', '#f3b9a0', '#b5cfa0', '#c9b2e6', '#f3e7d3'];
