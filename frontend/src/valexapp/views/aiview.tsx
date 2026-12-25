'use client';

import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useDemoState, useDemoStore, type Project, type Task, type Priority } from '@/data';

const RANK: Record<Priority, number> = { Urgent: -1, High: 0, Medium: 1, Low: 2 };
const IDEAS = ['Write a test for broken messages', 'Test the site on slow phones', 'Check color contrast on every page'];
const TRIES = ['What should I do first?', 'Check the team workload', 'Give me task ideas', 'Improve this project'];

function hm(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return [h && `${h} h`, m && `${m} min`].filter(Boolean).join(' ') || '0 min';
}
function mins(e: string): number {
  return e.includes('h') ? parseFloat(e) * 60 : parseFloat(e);
}
function plural(n: number, w: string): string {
  return `${n} ${w}${n === 1 ? '' : 's'}`;
}
function estimateWords(e: string): string {
  return e.replace(' h', e === '1 h' ? ' hour' : ' hours').replace(' min', ' minutes');
}
function isPast(due: string | null): boolean {
  if (!due) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return new Date(due) < today;
}
function first(tasks: Task[]): Task | undefined {
  return tasks.filter((k) => k.c < 2 && k.w === 'DU').sort((a, b) => RANK[a.p] - RANK[b.p])[0];
}
function load(project: Project): [string, Task[]][] {
  return project.who.map((w) => [w, project.tasks.filter((k) => k.w === w && k.c < 2)]);
}

function IdeasList({ project, onAdd }: { project: Project; onAdd: (title: string) => void }) {
  return (
    <ul>
      {IDEAS.map((t) => {
        const onBoard = project.tasks.some((k) => k.t === t);
        return (
          <li key={t}>
            {t}
            <button disabled={onBoard} onClick={() => onAdd(t)}>
              {onBoard ? 'On the board' : 'Add to board'}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function reply(q: string, project: Project, people: Record<string, { name: string }>, onAddTask: (title: string) => void): ReactNode {
  const s = q.toLowerCase();
  if (/idea|suggest/.test(s)) {
    return (
      <>
        Three things worth adding next.
        <IdeasList project={project} onAdd={onAddTask} />
      </>
    );
  }
  if (/workload|team|who/.test(s)) {
    return (
      <>
        Open work right now, by person.
        <ul>
          {load(project).map(([w, l]) => (
            <li key={w}>
              {w === 'DU' ? 'You' : people[w]?.name}
              <span>{l.length ? `${l.length} open, about ${hm(l.reduce((a, k) => a + mins(k.e), 0))}` : 'Nothing open'}</span>
            </li>
          ))}
        </ul>
      </>
    );
  }
  if (/improve|optimi/.test(s)) {
    const h = project.tasks.find((k) => k.c === 0 && RANK[k.p] <= 0);
    return h ? `Start "${h.t}" soon. It is high priority and still waiting in To do.` : 'Every high priority task is already moving. Finish what is in progress before starting more.';
  }
  const m = q.match(/(?:create|add)(?: a)?(?: new)? task:? ?(.*)/i);
  if (m) {
    const t = m[1].trim();
    if (!t) return 'What should the task be called? Try "Add task: write release notes".';
    const title = t[0].toUpperCase() + t.slice(1);
    onAddTask(title);
    return `Added "${title}" to To do.`;
  }
  const f = first(project.tasks);
  return f ? `Start with "${f.t}". It is your highest priority open task, and it should take about ${estimateWords(f.e)}.` : 'You have nothing open. Pick something from To do on the board.';
}

export default function AiView({ hidden }: { hidden?: boolean }) {
  const state = useDemoState();
  const store = useDemoStore();
  const project = state.projects[state.activeProjectIndex];
  const [tab, setTab] = useState<'Chat' | 'Insights' | 'Suggestions'>('Chat');
  const [log, setLog] = useState<{ q: string; a: ReactNode }[]>([]);
  const [input, setInput] = useState('');
  const talkRef = useRef<HTMLDivElement>(null);
  const justAsked = useRef(false);

  function addTask(title: string) {
    store.createTask(state.activeProjectIndex, 0, title);
  }

  function ask(q: string) {
    setLog((prev) => [...prev, { q, a: reply(q, project, state.people, addTask) }]);
    setTab('Chat');
    justAsked.current = true;
  }

  useEffect(() => {
    if (!justAsked.current) return;
    justAsked.current = false;
    const t = talkRef.current;
    const qs = t?.querySelectorAll('q');
    const lastQ = qs?.[qs.length - 1] as HTMLElement | undefined;
    if (t && lastQ) t.scrollTo({ top: lastQ.offsetTop - t.offsetTop - 6, behavior: 'smooth' });
  }, [log]);

  const insights = (() => {
    if (!project.tasks.length) {
      return (
        <>
          <q>Nothing to look at yet.</q>
          <div className="ans">Add a few tasks and I can tell you who is busy and what is late.</div>
        </>
      );
    }
    const d = project.tasks.filter((k) => k.c === 2).length;
    const l = [...load(project)].sort((a, b) => b[1].length - a[1].length)[0];
    const late = project.tasks.filter((k) => k.c < 2 && isPast(k.due)).length;
    return (
      <>
        <q>
          {d} of {plural(project.tasks.length, 'task')} {project.tasks.length === 1 ? 'is' : 'are'} done.
        </q>
        <div className="ans">
          {!l[1].length ? 'Nothing is open right now.' : `${l[0] === 'DU' ? 'You have' : `${state.people[l[0]]?.name} has`} the most open work, with ${plural(l[1].length, 'task')}.`}{' '}
          {late ? `${plural(late, 'task')} past the due date.` : 'Nothing is late.'}
        </div>
      </>
    );
  })();

  const view: Record<'Chat' | 'Insights' | 'Suggestions', ReactNode> = {
    Chat:
      log.length === 0 ? (
        <>
          <q>What are you working on today?</q>
          <div className="ans">Ask about your tasks, your team or what to do next. I can also add tasks to the board for you.</div>
        </>
      ) : (
        log.map((entry, i) => (
          <div key={i}>
            <q>{entry.q}</q>
            <div className="ans">{entry.a}</div>
          </div>
        ))
      ),
    Insights: insights,
    Suggestions: (
      <>
        <q>Worth adding next</q>
        <div className="ans">
          <IdeasList project={project} onAdd={addTask} />
        </div>
      </>
    ),
  };

  return (
    <section className="page" id="p-ai" hidden={hidden}>
      <div className="tabs" role="tablist">
        {(['Chat', 'Insights', 'Suggestions'] as const).map((k) => (
          <button key={k} role="tab" aria-selected={k === tab} onClick={() => setTab(k)}>
            {k}
          </button>
        ))}
      </div>
      <div id="talk" ref={talkRef}>
        {view[tab]}
      </div>
      <div className="col">
        <h2>Try one</h2>
        {TRIES.map((x) => (
          <button key={x} onClick={() => ask(x)}>
            {x}
          </button>
        ))}
      </div>
      <form
        className="ask"
        onSubmit={(e) => {
          e.preventDefault();
          const v = input.trim();
          if (v) {
            ask(v);
            setInput('');
          }
        }}
      >
        <input
          placeholder="Ask anything about your work"
          aria-label="Ask the assistant"
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        <button className="btn">Ask</button>
      </form>
    </section>
  );
}
