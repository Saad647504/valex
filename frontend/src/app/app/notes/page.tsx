'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import QuickNotes from '@/components/notes/quicknotes';

export default function NotesPage() {
  const router = useRouter();
  useEffect(() => { document.title = 'Quick Notes – Valex'; }, []);
  return <QuickNotes onBack={() => router.push('/app/board')} />;
}
