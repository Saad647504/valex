'use client';

import { forwardRef, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useDemoState, useDemoStore, NOTE_COLORS } from '@/data';
import { useAppRouter } from '../router/useapprouter';

export interface SearchDialogHandle {
  open(): void;
}

const CHIPS = ['All', 'Tasks', 'Notes', 'People', 'Projects'] as const;
type Chip = (typeof CHIPS)[number];
const COLUMN_NAMES = ['To do', 'In progress', 'Done'];

function plural(n: number, w: string): string {
  return `${n} ${w}${n === 1 ? '' : 's'}`;
}

function hit(text: string, q: string): ReactNode {
  if (!q) return text;
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return text;
  return (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  );
}

interface Result {
  group: Exclude<Chip, 'All'>;
  node: ReactNode;
  run: () => void;
}

/** Cmd/Ctrl+K search, ported from search()/found() in extra.js. */
const SearchDialog = forwardRef<SearchDialogHandle>(function SearchDialog(_props, ref) {
  const state = useDemoState();
  const store = useDemoStore();
  const { navigate } = useAppRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [filter, setFilter] = useState<Chip>('All');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);

  useImperativeHandle(ref, () => ({
    open() {
      setFilter('All');
      setQuery('');
      setSelected(0);
      dialogRef.current?.showModal();
      requestAnimationFrame(() => inputRef.current?.select());
    },
  }));

  function close() {
    dialogRef.current?.close();
  }

  function personName(w: string): string {
    return w === 'DU' ? state.me.first + ' ' + state.me.last : state.people[w]?.name ?? w;
  }

  const all: Result[] = useMemo(() => {
    const q = query.trim();
    const has = (...parts: (string | undefined)[]) => !q || parts.join(' ').toLowerCase().includes(q.toLowerCase());
    const r: Result[] = [];

    if (filter === 'All' || filter === 'Tasks') {
      state.projects.forEach((p, i) => {
        p.tasks.forEach((k) => {
          if (!has(k.t, k.n, `${p.key}-${k.id}`, personName(k.w))) return;
          r.push({
            group: 'Tasks',
            node: (
              <>
                <span className="tag">
                  {p.key}-{k.id}
                </span>
                <b>{hit(k.t, q)}</b>
                <small>
                  {p.name}, {COLUMN_NAMES[k.c].toLowerCase()}
                </small>
              </>
            ),
            run: () => {
              if (i !== state.activeProjectIndex) store.openProject(i);
              close();
              navigate(`/app/board?task=${k.id}`);
            },
          });
        });
      });
    }

    if (filter === 'All' || filter === 'Notes') {
      state.notes.forEach((n) => {
        if (!has(n.t, n.b, n.g)) return;
        r.push({
          group: 'Notes',
          node: (
            <>
              <i className="sq" style={{ background: NOTE_COLORS[n.c] }} />
              <b>{hit(n.t, q)}</b>
              <small>{n.g ? `#${n.g}` : ''}</small>
            </>
          ),
          run: () => {
            close();
            navigate(`/app/notes?note=${n.id}`);
          },
        });
      });
    }

    if (filter === 'All' || filter === 'People') {
      const keys = Array.from(new Set(['DU', ...Object.keys(state.people)]));
      keys.forEach((w) => {
        const name = personName(w);
        if (!has(name)) return;
        const color = w === 'DU' ? state.me.color : state.people[w]?.color ?? '#e2d3bd';
        const initials = w === 'DU' ? state.me.initials : w;
        const shared = state.projects.filter((p) => p.who.includes(w)).length;
        r.push({
          group: 'People',
          node: (
            <>
              <span className="av" style={{ background: color }}>
                {initials}
              </span>
              <b>{hit(name, q)}</b>
              <small>{w === 'DU' ? "That's you" : plural(shared, 'shared project')}</small>
            </>
          ),
          run: () => {
            close();
            navigate('/app/team');
          },
        });
      });
    }

    if (filter === 'All' || filter === 'Projects') {
      state.projects.forEach((p, i) => {
        if (!has(p.name, p.desc)) return;
        r.push({
          group: 'Projects',
          node: (
            <>
              <span className="tag">{p.key}</span>
              <b>{hit(p.name, q)}</b>
              <small>{plural(p.tasks.length, 'task')}</small>
            </>
          ),
          run: () => {
            store.openProject(i);
            close();
            navigate('/app/board');
          },
        });
      });
    }
    return r;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, query, state]);

  const max = filter === 'All' ? (query.trim() ? 6 : 4) : 30;
  const by: Record<string, number> = {};
  const shown: Result[] = [];
  for (const r of all) {
    by[r.group] = (by[r.group] || 0) + 1;
    if (by[r.group] > max) continue;
    shown.push(r);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    const n = shown.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setSelected((s) => (s + (e.key === 'ArrowDown' ? 1 : -1) + n) % Math.max(1, n));
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      shown[selected]?.run();
    }
  }

  let lastGroup = '';

  return (
    <dialog ref={dialogRef} id="sd" aria-label="Search" onClick={(e) => e.target === dialogRef.current && close()}>
      <input
        ref={inputRef}
        placeholder="Search tasks, notes, people"
        aria-label="Search"
        autoComplete="off"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setSelected(0);
        }}
        onKeyDown={onKeyDown}
      />
      <div className="chips">
        {CHIPS.map((c) => (
          <button
            key={c}
            aria-pressed={c === filter}
            onClick={() => {
              setFilter(c);
              setSelected(0);
              inputRef.current?.focus();
            }}
          >
            {c}
          </button>
        ))}
      </div>
      <div className="res" role="listbox">
        {shown.length === 0 && <p>Nothing matches &ldquo;{query.trim()}&rdquo;.</p>}
        {shown.map((r, i) => {
          const showHeader = r.group !== lastGroup;
          lastGroup = r.group;
          return (
            <div key={i}>
              {showHeader && <h3>{r.group}</h3>}
              <button aria-selected={i === selected} onClick={r.run}>
                {r.node}
              </button>
            </div>
          );
        })}
      </div>
    </dialog>
  );
});

export default SearchDialog;
