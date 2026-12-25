'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import GlobalSearch from '@/components/search/globalsearch';

export default function SearchPage() {
  const router = useRouter();
  useEffect(() => { document.title = 'Search – Valex'; }, []);
  return <GlobalSearch onBack={() => router.push('/app/board')} />;
}
