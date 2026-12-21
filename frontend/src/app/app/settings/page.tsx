'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import UserSettings from '@/components/profile/usersettings';

export default function SettingsPage() {
  const router = useRouter();
  useEffect(() => { document.title = 'Settings – Valex'; }, []);
  return <UserSettings onBack={() => router.push('/app/board')} />;
}
