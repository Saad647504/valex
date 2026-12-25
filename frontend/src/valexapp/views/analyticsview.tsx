'use client';
import ViewScaffold from './viewscaffold';
export default function AnalyticsView({ hidden }: { hidden?: boolean }) {
  return <ViewScaffold title="Analytics" pageId="stats" hidden={hidden} />;
}
