'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/authcontext';
import AnalyticsDashboard from '@/components/analytics/analyticsdashboard';

export default function AnalyticsPage() {
  const router = useRouter();
  const { user } = useAuth();
  useEffect(() => { document.title = 'Analytics – Valex'; }, []);
  return <AnalyticsDashboard userId={user?.id} onBack={() => router.push('/app/board')} />;
}
