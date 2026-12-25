'use client';
import ViewScaffold from './viewscaffold';
export default function BoardView({ projectId, taskId }: { projectId?: string; taskId?: string }) {
  return (
    <ViewScaffold title="Board">
      <p>project: {projectId ?? '(none)'}</p>
      <p>task: {taskId ?? '(none)'}</p>
    </ViewScaffold>
  );
}
