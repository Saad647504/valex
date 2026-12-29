'use client';

import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useDemoState, useDemoStore, type Project, type Task } from '@/data';
import { useAuth } from '@/data/auth';
import { aiAPI } from '@/lib/api';
import { dueOffsetDays } from '../board/dateformat';
import Waiting, { Cup } from '../chrome/waiting';
import NoProjectState from './noprojectstate';

const TRIES = ['What should I do first?', 'Check the team workload', 'Give me task ideas', 'Improve this project'];
const DEMO_IDEAS = ['Write a test for broken messages', 'Test the site on slow phones', 'Check color contrast on every page'];
const AI_UNAVAILABLE = "The AI can't answer right now. Try again.";

function plural(n: number, w: string): string {
  return `${n} ${w}${n === 1 ? '' : 's'}`;
}
// Counts calendar days here, not UTC, so a task due today is never "past the due date".
function isPast(due: string | null): boolean {
  return !!due && dueOffsetDays(due) < 0;
}
function load(project: Project): [string, Task[]][] {
  return project.who.map((w) => [w, project.tasks.filter((k) => k.w === w && k.c < 2)]);
}
function errorMessage(err: unknown): string {
  const anyErr = err as { body?: { error?: string; message?: string }; status?: number } | null;
  if (anyErr?.status === 503 || anyErr?.status === 429) return anyErr.body?.message || anyErr.body?.error || AI_UNAVAILABLE;
  return anyErr?.body?.error || AI_UNAVAILABLE;
}

/**
 * The AI can add a task when asked. It signals that by opening its
 * reply with "ADD_TASK: <title>" (see ai.routes.ts) - never prose this
 * has to guess at. attempted stays true even when title
 * comes back null (too long, or blank), so the caller can say so instead
 * of ever showing the raw marker line.
 */
function parseAddTask(message: string): { attempted: boolean; title: string | null; reply: string } {
  const [first, ...rest] = message.split('\n');
  const match = /^ADD_TASK:\s*(.*)$/i.exec(first.trim());
  if (!match) return { attempted: false, title: null, reply: message };
  const title = match[1].trim();
  return { attempted: true, title: title && title.length <= 200 ? title : null, reply: rest.join('\n').trim() };
}

function IdeasList({ ideas, project, onAdd }: { ideas: string[]; project: Project; onAdd: (title: string) => void }) {
  if (!ideas.length) return <p>Nothing to suggest right now.</p>;
  return (
    <ul>
      {ideas.map((t) => {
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

/** Plain text in, readable lines out. "- " and "1. " lines become list rows, and the words come in one after the other. */
function Answer({ text }: { text: string }) {
  let n = 0;
  const words = (line: string) =>
    line.split(/(\s+)/).map((w, i) => (w.trim() ? <span key={i} style={{ animationDelay: `${Math.min(n++ * 22, 1500)}ms` }}>{w}</span> : w));
  return (
    <div className="cq-text">
      {text.split('\n').map((line, i) => {
        const item = /^\s*(-|\u2022|\d+[.)])\s+(.*)$/.exec(line);
        if (item) return <p key={i} className="cq-li"><i style={{ animationDelay: `${Math.min(n * 22, 1500)}ms` }}>{/\d/.test(item[1]) ? item[1] : ''}</i><b>{words(item[2])}</b></p>;
        return line.trim() ? <p key={i}>{words(line)}</p> : null;
      })}
    </div>
  );
}

export default function AiView({ hidden }: { hidden?: boolean }) {
  const state = useDemoState();
  const store = useDemoStore();
  const { status } = useAuth();
  const project = state.projects[state.activeProjectIndex];
  const [tab, setTab] = useState<'Chat' | 'Insights' | 'Suggestions'>('Chat');
  const [log, setLog] = useState<{ q: string; a: string | null }[]>([]);
  const [input, setInput] = useState('');
  const [asking, setAsking] = useState(false);
  const [suggestions, setSuggestions] = useState<string[] | null>(null);
  const [suggestError, setSuggestError] = useState('');
  const [suggesting, setSuggesting] = useState(false);
  const talkRef = useRef<HTMLDivElement>(null);

  function addTask(title: string) {
    store.createTask(state.activeProjectIndex, 0, title);
  }

  function demoContext() {
    return {
      projectName: project.name,
      people: project.who.map((w) => (w === 'DU' ? state.me.first : (state.people[w]?.name ?? w).split(' ')[0])),
      tasks: project.tasks.slice(0, 50).map((t) => ({
        title: t.t,
        status: ['To do', 'In progress', 'Done'][t.c],
        priority: t.p,
        dueDate: t.due,
      })),
    };
  }

  async function ask(q: string) {
    setTab('Chat');
    setAsking(true);
    setLog((prev) => [...prev, { q, a: null }]);
    const answer = (a: string) => setLog((prev) => [...prev.slice(0, -1), { q, a }]);
    try {
      if (status === 'authenticated') {
        // A signed-in person is never sent through the no-account demo
        // path below just because the real project id hasn't arrived
        // yet - wait for it instead (asking stays true meanwhile).
        const projectId = realProjectId ?? (await store.awaitRealProjectId(project.key));
        // The server already checked the AI's answer and wrote the task
        // itself (ai.routes.ts) - this just shows what it said. The
        // board updates live the same way any other task creation does.
        const { message } = await aiAPI.chatInProject(q, projectId);
        answer(message);
      } else {
        // The demo has no server-side project to write to at all - this
        // is the only path left where the client itself still has to
        // read the AI's own marker and add the task locally.
        const { message } = await aiAPI.demoChat(q, demoContext());
        const parsed = parseAddTask(message);
        let a: string;
        if (!parsed.attempted) {
          a = message;
        } else if (!parsed.title) {
          a = parsed.reply || "I couldn't tell what to call that task - try asking again with a short title.";
        } else {
          const created = store.createTask(state.activeProjectIndex, 0, parsed.title);
          a = [parsed.reply, created ? `Added "${created.t}" to the board.` : `Couldn't add "${parsed.title}".`].filter(Boolean).join(' ');
        }
        answer(a);
      }
    } catch (err) {
      answer(errorMessage(err));
    } finally {
      setAsking(false);
    }
  }

  async function loadSuggestions() {
    if (status !== 'authenticated') {
      setSuggestions(DEMO_IDEAS);
      return;
    }
    setSuggesting(true);
    setSuggestError('');
    try {
      // Same reasoning as ask() above - a signed-in person's own project
      // id is worth waiting for, never swapped for the demo ideas list
      // just because it hasn't loaded yet.
      const projectId = realProjectId ?? (await store.awaitRealProjectId(project.key));
      const { suggestions } = await aiAPI.suggestTasksForProject(projectId);
      setSuggestions(suggestions);
    } catch (err) {
      setSuggestError(errorMessage(err));
      setSuggestions(null);
    } finally {
      setSuggesting(false);
    }
  }

  useEffect(() => {
    const t = talkRef.current;
    const last = t?.querySelector<HTMLElement>('.cq:last-child');
    if (t && last) t.scrollTo({ top: last.offsetTop - t.offsetTop - 8, behavior: 'smooth' });
  }, [log]);

  // Every app page mounts unconditionally (see shell.tsx) - a brand new
  // real account genuinely has zero projects until it creates one.
  if (!project) return <NoProjectState pageId="p-ai" hidden={hidden} />;
  const realProjectId = store.getRealProjectId(project.key);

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
    const open = project.tasks.filter((k) => k.c < 2).length;
    return (
      <>
        <q>
          {d} of {plural(project.tasks.length, 'task')} {project.tasks.length === 1 ? 'is' : 'are'} done.
        </q>
        <div className="ans">
          {!open ? 'Nothing is open right now.' : !l?.[1].length ? `${plural(open, 'open task')}, and nobody is on ${open === 1 ? 'it' : 'them'} yet.` : `${l[0] === 'DU' ? 'You have' : `${state.people[l[0]]?.name} has`} the most open work, with ${plural(l[1].length, 'task')}.`}{' '}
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
          <div className="ans">Ask about your tasks, your team or what to do next.</div>
        </>
      ) : (
        <>
          {log.map((entry, i) => (
            <div className="cq" key={i}>
              <p className="cq-me">{entry.q}</p>
              {entry.a === null ? (
                <Waiting>Looking at your board</Waiting>
              ) : (
                <div className="cq-ai">
                  <Cup />
                  <Answer text={entry.a} />
                </div>
              )}
            </div>
          ))}
        </>
      ),
    Insights: insights,
    Suggestions:
      suggestions === null ? (
        <>
          <q>Worth adding next</q>
          <div className="ans">
            {suggestError ? (
              <p className="er" role="alert">
                {suggestError}
              </p>
            ) : (
              <button className="btn" onClick={loadSuggestions} disabled={suggesting}>
                {suggesting ? 'Thinking…' : 'Suggest tasks'}
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <q>Worth adding next</q>
          <div className="ans">
            <IdeasList ideas={suggestions} project={project} onAdd={addTask} />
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
          <button key={x} onClick={() => ask(x)} disabled={asking}>
            {x}
          </button>
        ))}
      </div>
      <form
        className="ask"
        onSubmit={(e) => {
          e.preventDefault();
          const v = input.trim();
          if (v && !asking) {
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
          disabled={asking}
        />
        <button className="btn" disabled={asking}>
          Ask
        </button>
      </form>
    </section>
  );
}
