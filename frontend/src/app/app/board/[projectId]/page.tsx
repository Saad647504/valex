'use client';

import { useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import KanbanBoard from '@/components/projects/kanbanboard';
import { useAppNav } from '@/lib/appnav';

export default function ProjectBoardPage() {
  const params = useParams<{ projectId: string }>();
  const router = useRouter();
  const navigate = useAppNav();
  useEffect(() => { document.title = 'Board – Valex'; }, []);
  return (
    <KanbanBoard
      projectId={params.projectId}
      onBack={() => router.push('/app/board')}
      onNavigate={navigate}
    />
  );
}
