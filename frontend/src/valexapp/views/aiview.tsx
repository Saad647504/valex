'use client';
import ViewScaffold from './viewscaffold';
export default function AiView({ hidden }: { hidden?: boolean }) {
  return <ViewScaffold title="AI" hidden={hidden} />;
}
