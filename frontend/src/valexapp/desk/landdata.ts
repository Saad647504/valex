const TK = '<svg viewBox="0 0 24 24"><path d="M4 13l5.5 5.5L20 6"/></svg>';
const COL = ['To do', 'In progress', 'Done'];

export interface DupTask {
  c: number;
  id: string;
  t: string;
  ck: [string, boolean][];
  y: boolean;
  i: number;
}

/** design-kit/preview/land.js's TS array - the "live boards" demo's fixed flavor data. */
export const TS: DupTask[] = (
  [
    [0, 'FT-14', 'Fix mobile navigation', [['Reproduce on phones', 0], ['Update the layout', 0], ['Test on small screens', 0]], 1],
    [0, 'FT-26', 'Handle lost signal', [['Dim the plane', 0], ['Remove it later', 0]]],
    [1, 'FT-16', 'Decode live positions', [['Read the message', 1], ['Find the position', 0]]],
    [1, 'FT-17', 'Airport search', [['Load the list', 1], ['Match by code', 0]]],
    [2, 'FT-13', 'Set up database', [['Tables', 1], ['Indexes', 1]]],
  ] as [number, string, string, [string, number][], number?][]
).map(([c, id, t, ck, y], i) => ({ c, id, t, ck: ck.map(([s, n]) => [s, !!n] as [string, boolean]), y: !!y, i }));

function box(done: boolean): string {
  return `<span class="bx${done ? ' y' : ''}">${TK}</span>`;
}

function face(who: 'You' | 'Maya', meInitials: string): string {
  return `<span class="av" style="background:${who === 'You' ? '#c9b2e6' : '#b5cfa0'}">${who === 'You' ? meInitials : 'MC'}</span>`;
}

/** The `.dup` panel's static shell - who-bar and empty columns, cards are filled in by the engine. */
export function dupShellHtml(who: 'You' | 'Maya', label: string, meInitials: string): string {
  const cols = COL.map((c, i) => `<div class="c" data-c="${i}"><h3>${c}<span></span></h3></div>`).join('');
  return `<div class="who">${face(who, meInitials)}<b>${label}</b><span class="sy">Connected</span><u>Flight Tracker</u></div><div class="cs">${cols}</div>`;
}

export function taskCardHtml(k: DupTask, meInitials: string): string {
  const face1 = k.y ? '<img class="face" src="/valex/c/note.webp" alt="">' : '';
  const owner = k.y ? `<div class="ow1">${face('Maya', meInitials)}Maya Chen</div>` : '';
  const checks = k.ck.map(([t, n]) => `<div class="ck">${box(n)}<span>${t}</span></div>`).join('');
  return `${face1}<small>${k.id}</small><b>${k.t}</b>${owner}${checks}<em></em>`;
}

/** design-kit/preview/land.js's ST array - #s2's four task stages. */
export const ST: [string, string][] = [
  ['Capture a note', 'Written down before anyone forgets.'],
  ['Assign the task', 'One owner, one priority.'],
  ['Start focus', 'Time saved here stays with the task.'],
  ['Review together', 'Questions stay next to the work.'],
];

export function papHtml(): string {
  const checks: [string, boolean][] = [
    ['Reproduce on phones', true],
    ['Update the layout', true],
    ['Test on small screens', false],
  ];
  const ckHtml = checks.map(([t, d]) => `<button class="ck">${box(d)}<span>${t}</span></button>`).join('');
  return `<div class="kr"><b>FT-14</b><span>TASK</span></div><h3>Fix mobile navigation</h3><div class="ow" data-k="1"><i class="mk"></i><span class="av">MC</span><span>Maya Chen</span><span class="p">High</span></div><div class="ckl">${ckHtml}</div><div class="cmt" data-k="3"><i class="mk"></i><svg viewBox="0 0 24 24"><path d="M2.500 4h19v13H11l-4 4v-4H2.500z"/></svg><b>Maya</b><span>Ready to test.</span></div>`;
}

/** design-kit/preview/land.js's #s3 step list. */
export const S3_STEPS: [string, string, string][] = [
  ['You move a task', 'Next.js', 'PATCH /api/tasks/:id/move'],
  ['Valex saves it', 'Node.js / PostgreSQL', "Checks you\u2019re on the project"],
  ['Maya sees it', 'Socket.IO', 'task-moved, project only'],
];

export function s3ListHtml(): string {
  return S3_STEPS.map(
    ([h, t, x], i) =>
      `<li><div class="crop">${i ? '' : '<i class="vr"></i>'}</div><h3><i>0${i + 1}</i>${h}</h3><code>${t}</code><p>${x}</p></li>`
  ).join('');
}
