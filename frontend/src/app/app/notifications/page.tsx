'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import NotificationsPage from '@/components/notifications/notificationspage';
import { useAppNav } from '@/lib/appnav';

export default function AppNotificationsPage() {
  const router = useRouter();
  const navigateToRoute = useAppNav();
  useEffect(() => { document.title = 'Notifications – Valex'; }, []);
  return <NotificationsPage onBack={() => router.push('/app/board')} onNavigate={(view) => navigateToRoute(view)} />;
}
