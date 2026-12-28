'use client';

import { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import type { Project } from '@/data';
import { useDemoState, useDemoStore } from '@/data';

export interface ProjectFormHandle {
  open(index: number | null, heading?: string): void;
}

/** New/rename project dialog, ported from projectForm() in extra.js. */
const ProjectForm = forwardRef<ProjectFormHandle>(function ProjectForm(_props, ref) {
  const state = useDemoState();
  const store = useDemoStore();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [heading, setHeading] = useState<string | null>(null);

  useImperativeHandle(ref, () => ({
    open(i, customHeading) {
      const p: Pick<Project, 'name' | 'desc'> = i != null ? state.projects[i] : { name: '', desc: '' };
      setIndex(i);
      setName(p.name);
      setDesc(p.desc);
      setHeading(customHeading ?? null);
      dialogRef.current?.showModal();
    },
  }));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    dialogRef.current?.close();
    if (index != null) store.renameProject(index, trimmed, desc.trim());
    else store.createProject(trimmed, desc.trim());
  }

  return (
    <dialog ref={dialogRef} className="slipd" onClick={(e) => e.target === dialogRef.current && dialogRef.current?.close()}>
      <form onSubmit={submit}>
        <h2>{heading ?? (index == null ? 'New project' : 'Rename project')}</h2>
        <label>
          Name
          <input required maxLength={50} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          What is it about?
          <textarea maxLength={160} value={desc} onChange={(e) => setDesc(e.target.value)} />
        </label>
        <div className="f">
          <button className="yb">{index == null ? 'Create' : 'Save'}</button>
          <button className="lk k2" type="button" onClick={() => dialogRef.current?.close()}>
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  );
});

export default ProjectForm;
