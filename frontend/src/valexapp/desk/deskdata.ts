import type { DemoState } from '@/data';

const TK = '<svg viewBox="0 0 24 24"><path d="M4 13l5.5 5.5L20 6"/></svg>';
const COL = ['To do', 'In progress', 'Done'];
const NC = ['#fdd14b', '#f3b9a0', '#b5cfa0', '#c9b2e6', '#f3e7d3'];

function hm(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return [h && `${h} h`, m && `${m} min`].filter(Boolean).join(' ') || '0 min';
}

function dn(i: number): string {
  const d = new Date();
  d.setDate(d.getDate() - (13 - i));
  return d.toLocaleDateString('en', { weekday: 'short' });
}

function dayLabel(iso: string): string {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const d = new Date(iso);
  d.setHours(0, 0, 0, 0);
  const diff = Math.round((d.getTime() - today.getTime()) / 86400000);
  if (diff === -1) return 'Yesterday';
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  return d.toLocaleDateString('en', diff > 1 && diff < 7 ? { weekday: 'long' } : { month: 'short', day: 'numeric' });
}

/** The living-board mini screen, exactly as the preview hardcodes it - this is a flavor shot, not live data. */
export function miniBoardHtml(loop: boolean): string {
  const cols = COL.map((h, i) => `<div class="s" style="left:${27 + i * 310}px"><h3>${h}</h3></div>`).join('');
  return `<div class="ls ls-b${loop ? ' loop' : ''}">${cols}<div class="k mv" style="left:41px;top:112px">Fix mobile navigation${TK}</div><div class="k" style="left:41px;top:234px">Draw flight paths</div><div class="k" style="left:41px;top:356px">Handle lost signal</div><div class="k" style="left:351px;top:112px">Decode live positions</div><div class="k" style="left:351px;top:234px">Airport search</div><div class="k" style="left:661px;top:112px">Show live map${TK}</div></div>`;
}

function esc(s: string): string {
  return s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c] as string);
}

export function screenHtml(key: string, state: DemoState): string {
  switch (key) {
    case 'hiA': {
      const h = new Date().getHours();
      const due = state.projects
        .flatMap((p) => p.tasks)
        .filter((t) => t.c < 2 && t.w === 'DU' && t.due != null)
        .sort((a, b) => (a.due! < b.due! ? -1 : 1))
        .slice(0, 3);
      const rows = due
        .map((t, i) => `<p${i ? '' : ' class="y"'}><span>${esc(t.t)}</span><span>${dayLabel(t.due!)}</span></p>`)
        .join('');
      return `<div class="ls ls-t"><b>Good ${h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'}.</b>${rows}</div>`;
    }
    case 'hiB':
      return '<div class="ls ls-y"><b>Move a card.<br>Everyone sees it.</b></div>';
    case 'hiC':
      return miniBoardHtml(true);
    case 'board':
      return miniBoardHtml(false);
    case 'focus':
      return '<div class="ls ls-f"><b>18:42</b><p>Decode live positions</p><i></i></div>';
    case 'notes': {
      const seeds: [string, number][] = [
        ['Menu clips on small phones', 0],
        ['Ask Sarah about API limits', 1],
        ['Darker plane icons', 2],
      ];
      const notes = seeds
        .map(
          ([t, c], i) =>
            `<div class="n" style="left:${42 + i * 300}px;top:106px;animation-delay:${0.12 + i * 0.12}s;background:${NC[c]}">${t}</div>`
        )
        .join('');
      return `<div class="ls ls-n">${notes}</div>`;
    }
    case 'ai':
      return '<div class="ls ls-a"><q></q><div>Start with \u201cDecode live positions\u201d. It is your highest priority open task, and it should take about 2 hours.</div></div>';
    case 'stats': {
      const week = state.focusHistory.slice(7);
      const total = hm(week.reduce((a, b) => a + b, 0));
      const bars = week
        .map((v, i) => `<span><i style="height:${v}%;animation-delay:${0.12 + i * 0.05}s"></i>${dn(7 + i)[0]}</span>`)
        .join('');
      return `<div class="ls ls-s"><b>${total} of focus</b><div>${bars}</div></div>`;
    }
    default:
      return '';
  }
}

export interface DeskObject {
  id: 'board' | 'focus' | 'ai' | 'stats' | 'notes';
  name: string;
  line: string;
  pos: Record<string, number>;
  rot: number;
  i: number;
}

export const DESK_OBJECTS: DeskObject[] = [
  { id: 'board', name: 'Board', line: 'Plan the work. Everyone sees it move.', pos: { top: 52, left: 5, width: 26, height: 33.2 }, rot: 0, i: 0 },
  { id: 'focus', name: 'Focus', line: 'Pick one task. Everything else goes dark.', pos: { top: 14, left: 12, width: 15.6, height: 23.4 }, rot: 15, i: 1 },
  { id: 'ai', name: 'AI', line: 'Ask what to do next.', pos: { top: 17, right: 16, width: 9.8, height: 14.6 }, rot: 0, i: 2 },
  { id: 'stats', name: 'Analytics', line: 'See where your time went.', pos: { top: 45, right: 11.5, width: 18.9, height: 28.3 }, rot: 0, i: 3 },
  { id: 'notes', name: 'Notes', line: 'Catch it before you forget it.', pos: { top: 40, left: 25, width: 6, height: 8.5 }, rot: -6, i: 4 },
];

export const LINE: Record<'A' | 'B' | 'C', string> = {
  A: 'One desk for your whole team.',
  B: 'Project boards for small teams.',
  C: 'Everything here does something.',
};
