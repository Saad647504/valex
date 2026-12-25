'use client';
import ViewScaffold from './viewscaffold';
export default function SettingsView({ hidden }: { hidden?: boolean }) {
  return <ViewScaffold title="Settings" hidden={hidden} />;
}
