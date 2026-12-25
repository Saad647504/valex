'use client';
import ViewScaffold from './viewscaffold';
export default function ProjectsView({ hidden }: { hidden?: boolean }) {
  return <ViewScaffold title="Projects" hidden={hidden} />;
}
