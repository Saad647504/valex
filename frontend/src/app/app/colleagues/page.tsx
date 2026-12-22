'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Colleagues from '@/components/team/colleagues';

export default function ColleaguesPage() {
  const router = useRouter();
  useEffect(() => { document.title = 'Colleagues – Valex'; }, []);
  return <Colleagues onBack={() => router.push('/app/people')} />;
}
