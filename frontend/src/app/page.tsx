'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/contexts/authcontext';
import { useNotifications } from '@/contexts/notificationcontext';
import AuthWrapper from '@/components/auth/authwrapper';
import DeskScene from '@/components/deskscene';
import SimplePeopleSearch from '@/components/people/simplepeoplesearch';
import GlobalSearch from '@/components/search/globalsearch';
import NotificationsPage from '@/components/notifications/notificationspage';
import Colleagues from '@/components/team/colleagues';
import LandingSections from '@/components/landing/landingsections';
import RealtimeDive from '@/components/landing/realtimedive';
import PendingInvitations from '@/components/team/pendinginvitations';
import { pingBackendHealth } from '@/lib/api';
import { useAppNav } from '@/lib/appnav';

// Views that now live at their own /app/* route (board, focus timer, notes,
// AI, analytics, settings) - handleNavigation redirects to those instead of
// flipping local state. Everything else below still uses the legacy
// selectedView state machine.
const ROUTED_VIEWS = new Set(['projects', 'kanban', 'timer', 'notes', 'ai', 'analytics', 'profile']);

function MainPage() {
  const [selectedView, setSelectedView] = useState<string | null>(null);
  const [navigationHistory, setNavigationHistory] = useState<string[]>([]);
  const { user, demoLogin } = useAuth();
  const { error: notifyError } = useNotifications();
  const navigateToRoute = useAppNav();

  // Fire on first mount (whichever view that is) so a sleeping free-tier
  // backend starts waking before Try demo/login is even clicked.
  useEffect(() => {
    pingBackendHealth();
  }, []);

  useEffect(() => {
    const titles: Record<string, string> = {
      people: 'Find People – Valex',
      colleagues: 'Colleagues – Valex',
      search: 'Search – Valex',
      notifications: 'Notifications – Valex',
      invitations: 'Team Invitations – Valex',
      login: 'Sign in – Valex',
    };
    document.title = selectedView ? titles[selectedView] ?? 'Valex' : 'Valex – Real-time project boards for small teams';
  }, [selectedView]);

  const handleNavigation = async (view: string, projectId?: string) => {
    // Board/Focus/Notes/AI/Analytics/Settings now live at real /app/* routes,
    // which are auth-gated - a logged-out visitor clicking a desk object (or
    // pressing its shortcut) needs a demo session started first, otherwise
    // the /app layout immediately bounces them back to "/" (looked like the
    // click "just refreshed the page").
    if (ROUTED_VIEWS.has(view)) {
      if (!user) {
        try {
          await demoLogin();
        } catch {
          notifyError('Demo unavailable', 'Could not start the demo right now. Please try again.', { variant: 'center', duration: 2600 });
          return;
        }
      }
      navigateToRoute(view, projectId);
      return;
    }

    // Update navigation history and view together
    if (selectedView && selectedView !== view) {
      const newHistory = [...navigationHistory, selectedView];
      setNavigationHistory(newHistory);
    }

    setSelectedView(view);
  };

  const handleBack = () => {
    if (navigationHistory.length > 0) {
      // Go back to the previous view in history
      const previousView = navigationHistory[navigationHistory.length - 1];
      const newHistory = navigationHistory.slice(0, -1);

      setNavigationHistory(newHistory);
      setSelectedView(previousView);
    } else {
      // No history - go back to landing
      setSelectedView(null);
    }
  };

  // Global navigation events for components that don't receive onNavigate
  useEffect(() => {
    const handler = (ev: Event) => {
      try {
        const ce = ev as CustomEvent<string>;
        const targetView = ce.detail;
        if (typeof targetView === 'string') {
          handleNavigation(targetView);
        }
      } catch {}
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('navigate', handler as EventListener);
    }
    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('navigate', handler as EventListener);
      }
    };
  }, [selectedView, navigationHistory]);

  try {
    // Handle different views
    if (selectedView === 'people') {
      return <SimplePeopleSearch onBack={handleBack} onNavigate={handleNavigation} />;
    }
    
    if (selectedView === 'colleagues') {
      return <Colleagues onBack={handleBack} />;
    }
    
    if (selectedView === 'search') {
      return <GlobalSearch onBack={handleBack} />;
    }
    
    if (selectedView === 'notifications') {
      return <NotificationsPage onBack={handleBack} onNavigate={handleNavigation} />;
    }

    if (selectedView === 'invitations') {
      return (
        <div className="min-h-screen bg-bg text-ink">
          <div className="container mx-auto px-6 py-8">
            <div className="flex items-center justify-between mb-8">
              <h1 className="text-2xl font-heading font-bold">Team Invitations</h1>
              <button
                onClick={handleBack}
                className="text-muted hover:text-ink transition-colors"
              >
                ← Back
              </button>
            </div>
            <PendingInvitations />
          </div>
        </div>
      );
    }
    
    if (selectedView === 'login') {
      return <AuthWrapper onBack={handleBack} />;
    }
    
    // Show proper dashboard for logged in users
    if (user) {
      return <DeskScene onNavigate={handleNavigation} isLoggedIn={!!user} />;
    }

    // Show landing page for non-logged in users
    return (
      <div className="relative">
        <RealtimeDive>
          <DeskScene onNavigate={handleNavigation} isLoggedIn={false} />
        </RealtimeDive>
        <LandingSections onNavigate={handleNavigation} />
      </div>
    );
  } catch (error) {
    console.error('Error in MainPage component:', error);
    return (
      <div className="min-h-screen bg-bg flex items-center justify-center text-ink">
        <div className="text-lg">Error loading page. Check console.</div>
      </div>
    );
  }
}

export default function Home() {
  const { loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-bg flex items-center justify-center">
        <div className="text-center">
          <div className="w-12 h-12 border-4 border-line border-t-cta rounded-full animate-spin mx-auto mb-4"></div>
          <div className="text-muted text-lg">Loading your workspace...</div>
        </div>
      </div>
    );
  }

  return <MainPage />;
}
