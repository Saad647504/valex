'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import SimplePeopleSearch from '@/components/people/simplepeoplesearch';
import { useAppNav } from '@/lib/appnav';

export default function PeoplePage() {
  const router = useRouter();
  const navigateToRoute = useAppNav();
  useEffect(() => { document.title = 'Find People – Valex'; }, []);
  return <SimplePeopleSearch onBack={() => router.push('/app/board')} onNavigate={(view) => navigateToRoute(view)} />;
}
