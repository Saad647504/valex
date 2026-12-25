'use client';
import ViewScaffold from './viewscaffold';
export default function TeamView({ hidden }: { hidden?: boolean }) {
  return <ViewScaffold title="Team" hidden={hidden} />;
}
