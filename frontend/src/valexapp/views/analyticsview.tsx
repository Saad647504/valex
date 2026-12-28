'use client';

import { useEffect, useState } from 'react';
import { useDemoState } from '@/data';
import type { Priority } from '@/data';
import NoProjectState from './noprojectstate';

function hm(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return [h && `${h} h`, m && `${m} min`].filter(Boolean).join(' ') || '0 min';
}
function dn(i: number): string {
  const d = new Date();
  d.setDate(d.getDate() - 13 + i);
  return d.toLocaleDateString('en', { weekday: 'short' });
}
const PRI_COLOR: Record<string, string> = { Urgent: '#e8795a', High: '#f3b9a0', Medium: '#b5cfa0', Low: '#c9b2e6' };

function Chart({ data, range, label }: { data: number[]; range: 7 | 14; label: (v: number) => string }) {
  const s = 14 - range;
  const x = data.slice(s);
  const m = Math.max(...x, 1);
  return (
    <>
      <div className="bars">
        {x.map((v, i) => (
          <span key={i} tabIndex={0} data-v={`${dn(s + i)}, ${label(v)}`} aria-label={`${dn(s + i)}, ${label(v)}`}>
            <i style={{ height: `${v ? (v / m) * 88 : 0}%`, animationDelay: `${i * 0.03}s` }} />
          </span>
        ))}
      </div>
      <div className="days">
        {x.map((v, i) => (
          <span key={i}>{range === 7 ? dn(s + i) : dn(s + i)[0]}</span>
        ))}
      </div>
    </>
  );
}

export default function AnalyticsView({ hidden }: { hidden?: boolean }) {
  const state = useDemoState();
  const project = state.projects[state.activeProjectIndex];
  const [range, setRange] = useState<7 | 14>(7);

  useEffect(() => {
    if (!hidden) document.title = 'Analytics – Valex';
  }, [hidden]);

  // Every app page mounts unconditionally (see shell.tsx) - a brand new
  // real account genuinely has zero projects until it creates one.
  if (!project) return <NoProjectState pageId="p-stats" hidden={hidden} />;

  const d = project.tasks.filter((k) => k.c === 2).length;
  const g = project.tasks.filter((k) => k.c === 1).length;
  const w = state.focusHistory.slice(14 - range).reduce((a, b) => a + b, 0);
  const priorities: Priority[] = (['Urgent', 'High', 'Medium', 'Low'] as Priority[]).filter(
    (p) => p !== 'Urgent' || project.tasks.some((k) => k.p === p)
  );
  const P = priorities.map((p): [Priority, number] => [p, project.tasks.filter((k) => k.p === p).length]);
  const mx = Math.max(...P.map((p) => p[1]), 1);

  const longest = (() => {
    const a = state.focusHistory.slice(14 - range);
    const m = Math.max(...a);
    if (!m) return 'No focus time yet. Start the timer on a task and your days show up here.';
    const i = a.lastIndexOf(m);
    const x = new Date();
    x.setDate(x.getDate() - range + 1 + i);
    return `Your longest focus day was ${i === range - 1 ? 'today' : x.toLocaleDateString('en', { weekday: 'long' })}, with ${hm(m)}.`;
  })();

  return (
    <section className="page" id="p-stats" hidden={hidden}>
      <header>
        <div>
          <h1>
            <em>{hm(w)}</em> of focus in {range} days
          </h1>
          <p>
            {d} of {project.tasks.length} tasks done, {g} in progress on {project.name}.
          </p>
        </div>
        <div className="r seg">
          {[7, 14].map((r) => (
            <button key={r} aria-pressed={r === range} onClick={() => setRange(r as 7 | 14)}>
              {r} days
            </button>
          ))}
        </div>
      </header>
      <div className="tab">
        <div>
          <h2>Focus time</h2>
          <p>Minutes per day</p>
          <Chart data={state.focusHistory} range={range} label={(v) => (v ? hm(v) : 'no focus')} />
        </div>
        <div>
          <h2>Priorities</h2>
          <p>{project.name}</p>
          <div className="pri">
            {P.map(([p, c]) => (
              <div key={p} style={{ ['--w' as string]: `${(c / mx) * 100}%`, ['--c' as string]: PRI_COLOR[p] }}>
                {p}
                <i />
                {c}
              </div>
            ))}
          </div>
        </div>
        <div>
          <h2>Tasks finished</h2>
          <p>Per day, all projects</p>
          <Chart data={state.finishedHistory} range={range} label={(v) => (v === 1 ? '1 task' : `${v} tasks`)} />
        </div>
        <div>
          <h2>Worth knowing</h2>
          <p style={{ fontSize: 18, color: '#e6dcc8', marginTop: 12, lineHeight: 1.5 }}>{longest}</p>
        </div>
      </div>
    </section>
  );
}
