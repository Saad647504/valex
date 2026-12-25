'use client';
import ViewScaffold from './viewscaffold';
export default function FocusView({ hidden }: { hidden?: boolean }) {
  return <ViewScaffold title="Focus" hidden={hidden} />;
}
