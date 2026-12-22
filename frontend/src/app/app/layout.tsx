'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/authcontext';
import AppSidebar from '@/components/shared/appsidebar';
import AppTopBar from '@/components/shared/apptopbar';

export default function AppShellLayout({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) router.replace('/');
  }, [loading, user, router]);

  if (loading || !user) {
    return (
      <div className="min-h-screen bg-bg flex items-center justify-center">
        <div className="w-10 h-10 border-4 border-line border-t-cta rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-bg">
      <AppSidebar />
      <main className="flex-1 min-w-0 pb-16 md:pb-0">
        <AppTopBar />
        {children}
      </main>
    </div>
  );
}
