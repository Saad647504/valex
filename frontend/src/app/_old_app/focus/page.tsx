'use client';

import { useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import FocusTimer from '@/components/timer/focustimer';
import { useAppNav } from '@/lib/appnav';

export default function FocusPage() {
  const router = useRouter();
  const navigate = useAppNav();
  const searchParams = useSearchParams();
  const projectId = searchParams.get('project') || undefined;
  useEffect(() => { document.title = 'Focus Timer – Valex'; }, []);
  return (
    <FocusTimer
      projectId={projectId}
      onBack={() => router.push('/app/board')}
      onNavigate={navigate}
    />
  );
}
