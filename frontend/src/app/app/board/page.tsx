'use client';

import { useEffect } from 'react';
import ProjectsDashboard from '@/components/projects/projectsdashboard';
import DiscoverCard from '@/components/shared/discovercard';
import { useAppNav } from '@/lib/appnav';

export default function BoardPage() {
  const navigate = useAppNav();
  useEffect(() => { document.title = 'Projects – Valex'; }, []);
  return (
    <>
      <DiscoverCard />
      <ProjectsDashboard onNavigate={navigate} />
    </>
  );
}
