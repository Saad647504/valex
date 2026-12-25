'use client';
import ViewScaffold from './viewscaffold';
export default function NotesView({ hidden }: { hidden?: boolean }) {
  return <ViewScaffold title="Notes" hidden={hidden} />;
}
