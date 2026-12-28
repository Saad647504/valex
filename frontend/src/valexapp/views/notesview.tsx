'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useDemoState, useDemoStore, NOTE_COLORS, type Note } from '@/data';
import { useAppRouter } from '../router/useapprouter';
import Waiting from '../chrome/waiting';
import ConfirmDialog, { type ConfirmDialogHandle } from '../board/confirmdialog';
import { say } from '../board/toast';

const NC = NOTE_COLORS;

function isoInDays(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString();
}

export default function NotesView({ hidden, noteId }: { hidden?: boolean; noteId?: string }) {
  const state = useDemoState();
  const store = useDemoStore();
  const { navigate } = useAppRouter();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'new' | 'az'>('new');
  const [listMode, setListMode] = useState(false);
  const [editing, setEditing] = useState<Note | null | undefined>(undefined);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const confirmRef = useRef<ConfirmDialogHandle>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (editing !== undefined && !dialog.open) dialog.showModal();
    if (editing === undefined && dialog.open) dialog.close();
  }, [editing]);

  // Deep link from search: /app/notes?note=<id> opens that note's editor.
  useEffect(() => {
    if (!noteId) return;
    const found = state.notes.find((n) => n.id === noteId);
    if (found) setEditing(found);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteId]);

  // A note just reopened right after creating it is still showing under
  // its temporary id until the create resolves - once it does, follow the
  // swap to the real one instead of going on editing a note that no
  // longer exists in state.notes under this id.
  useEffect(() => {
    if (!editing) return;
    const realId = store.getRealNoteId(editing.id);
    if (realId === editing.id) return;
    const swapped = state.notes.find((n) => n.id === realId);
    if (swapped) setEditing(swapped);
  }, [editing, state.notes, store]);

  const q = query.trim().toLowerCase();
  const filtered = state.notes.filter((n) => (n.t + n.b + n.g).toLowerCase().includes(q));
  const base = sort === 'az' ? [...filtered].sort((a, b) => a.t.localeCompare(b.t)) : filtered;
  const list = [...base.filter((n) => n.pinned), ...base.filter((n) => !n.pinned)];

  return (
    <section className="page" id="p-notes" hidden={hidden}>
      <header>
        <div>
          <h1>Notes</h1>
          <p>Yours, and the ones your team shared.</p>
        </div>
        <div className="r">
          <select className="nsel" aria-label="Sort notes" value={sort} onChange={(e) => setSort(e.target.value as 'new' | 'az')}>
            <option value="new">Newest first</option>
            <option value="az">A to Z</option>
          </select>
          <button className="lk nv" onClick={() => setListMode((v) => !v)}>
            {listMode ? 'Show as notes' : 'Show as list'}
          </button>
          <input
            className="find"
            placeholder="Search notes"
            aria-label="Search notes"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {/* Not while loading: the finished load replaces the list, and a note made before it would vanish from the wall. */}
          <button className="btn" disabled={state.loadStatus === 'loading'} onClick={() => setEditing(null)}>
            New note
          </button>
        </div>
      </header>
      <div id="wall" className={listMode ? 'li' : ''}>
        {state.loadStatus === 'failed' ? (
          <div className="empty-state">
            <p>Couldn&rsquo;t load your notes.</p>
            <button className="yb" type="button" onClick={() => store.retryLoad()}>
              Try again
            </button>
          </div>
        ) : state.loadStatus === 'loading' ? (
          <Waiting>Getting your notes</Waiting>
        ) : list.length ? (
          list.map((n) => (
            <button
              key={n.id}
              className="note"
              style={{ background: `linear-gradient(160deg,#ffffff2e,transparent 45%,#00000014),${NC[n.c]}`, ['--r' as string]: '0deg' }}
              onClick={() => setEditing(n)}
            >
              <b>{n.t}</b>
              <p>{n.b}</p>
              <small>
                {[n.pinned && 'Pinned', n.g && `#${n.g}`, n.pv && 'Only you'].filter(Boolean).join(', ')}
              </small>
            </button>
          ))
        ) : (
          <p>{q ? `Nothing matches \u201c${query}\u201d.` : 'No notes yet.'}</p>
        )}
      </div>
      <dialog ref={dialogRef} id="nd" aria-label="Note" onClose={() => setEditing(undefined)}>
        {editing !== undefined && (
          <NoteForm
            dialogRef={dialogRef}
            note={editing}
            onClose={() => dialogRef.current?.close()}
            onMakeTask={(n) => {
              const task = store.createTask(state.activeProjectIndex, 0, n.t);
              if (!task) return;
              store.updateTaskDescription(state.activeProjectIndex, task.id, n.b);
              store.updateTaskDue(state.activeProjectIndex, task.id, isoInDays(7));
              dialogRef.current?.close();
              navigate(`/app/board?task=${task.id}`);
            }}
            onDelete={(n) =>
              confirmRef.current?.open({
                heading: 'Delete this note?',
                body: 'It goes for good.',
                confirmLabel: 'Delete',
                onConfirm: () => {
                  dialogRef.current?.close();
                  store.deleteNote(n.id);
                  say('Note deleted');
                },
              })
            }
          />
        )}
      </dialog>
      <ConfirmDialog ref={confirmRef} />
    </section>
  );
}

function NoteForm({
  dialogRef,
  note,
  onClose,
  onMakeTask,
  onDelete,
}: {
  dialogRef: React.RefObject<HTMLDialogElement>;
  note: Note | null;
  onClose: () => void;
  onMakeTask: (n: Note) => void;
  onDelete: (n: Note) => void;
}) {
  const store = useDemoStore();
  const [t, setT] = useState(note?.t ?? '');
  const [b, setB] = useState(note?.b ?? '');
  const [g, setG] = useState(note?.g ?? '');
  const [shared, setShared] = useState(note ? !note.pv : true);
  const [pinned, setPinned] = useState(note?.pinned ?? false);
  const [c, setC] = useState(note?.c ?? 0);

  // The color is the whole popup's background, same as the preview's own
  // nd.style.background=NC[c] - setting it on the <form> instead leaves the
  // dialog's own padding showing its base cream color as a visible border.
  useLayoutEffect(() => {
    if (dialogRef.current) dialogRef.current.style.background = NC[c];
  }, [c, dialogRef]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (t.trim() || b.trim()) {
      store.saveNote({ id: note?.id, t: t.trim() || 'Untitled', b: b.trim(), g: g.replace(/[#\s]/g, ''), c, pv: !shared, pinned });
    }
    onClose();
  }

  return (
    <form method="dialog" onSubmit={submit}>
      <input className="t" placeholder="Title" aria-label="Title" value={t} onChange={(e) => setT(e.target.value)} />
      <textarea placeholder="Write it down" aria-label="Note" value={b} onChange={(e) => setB(e.target.value)} />
      <input className="tg" placeholder="Tag" aria-label="Tag" value={g} onChange={(e) => setG(e.target.value)} />
      <label className="shr">
        <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} />
        Share with my team
      </label>
      <label className="shr">
        <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
        Keep at the top
      </label>
      <div className="sw">
        {NC.map((x, i) => (
          <button key={x} type="button" style={{ background: x }} aria-pressed={i === c} aria-label={`Paper color ${i + 1}`} onClick={() => setC(i)} />
        ))}
      </div>
      <div className="f">
        <button className="btn" style={{ background: '#33260a', color: '#fff6e0' }}>
          Save
        </button>
        <button className="ln" type="button" onClick={onClose}>
          Cancel
        </button>
        <button className="ln mk2" type="button" hidden={!note} onClick={() => note && onMakeTask(note)}>
          Make it a task
        </button>
        <button className="ln del" type="button" hidden={!note} onClick={() => note && onDelete(note)}>
          Delete
        </button>
      </div>
    </form>
  );
}
