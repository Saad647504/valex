'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/contexts/authcontext';
import { useProjects } from '@/contexts/projectcontext';
import { LayoutGrid, Users, Search, LogOut, Command } from 'lucide-react';

interface SidebarProps {
  onNavigate: (view: string, projectId?: string) => void;
  activeProjectId?: string;
}

export default function Sidebar({ onNavigate, activeProjectId }: SidebarProps) {
  const { user, logout } = useAuth();
  const { projects } = useProjects();
  const [showSearchHint, setShowSearchHint] = useState(false);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onNavigate('search');
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const taskCount = (project: { columns?: { tasks: unknown[] }[] }) =>
    (project.columns || []).reduce((sum, c) => sum + (c.tasks?.length || 0), 0);

  const initials = (firstName: string, lastName: string) => `${firstName.charAt(0)}${lastName.charAt(0)}`.toUpperCase();

  return (
    <aside className="hidden md:flex w-64 flex-shrink-0 flex-col border-r border-line bg-surface h-screen sticky top-0">
      <div className="px-5 py-5 border-b border-line">
        <button
          onClick={() => onNavigate('projects')}
          className="text-lg font-extrabold tracking-tight text-ink font-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-btn"
        >
          VALEX
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        <button
          onClick={() => onNavigate('projects')}
          className="flex w-full items-center gap-2.5 rounded-btn px-3 py-2 text-sm font-medium text-ink duration transition-colors ease-smooth hover:bg-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <LayoutGrid className="w-4 h-4 text-muted" />
          Projects
          <span className="ml-auto rounded-full bg-pastel-yellow px-2 py-0.5 text-xs font-semibold text-ink">
            {projects.length}
          </span>
        </button>

        <button
          onClick={() => onNavigate('colleagues')}
          className="flex w-full items-center gap-2.5 rounded-btn px-3 py-2 text-sm font-medium text-ink duration transition-colors ease-smooth hover:bg-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <Users className="w-4 h-4 text-muted" />
          Team
        </button>

        <button
          onClick={() => onNavigate('search')}
          onMouseEnter={() => setShowSearchHint(true)}
          onMouseLeave={() => setShowSearchHint(false)}
          className="flex w-full items-center gap-2.5 rounded-btn px-3 py-2 text-sm font-medium text-ink duration transition-colors ease-smooth hover:bg-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <Search className="w-4 h-4 text-muted" />
          Search
          <span className={`ml-auto flex items-center gap-0.5 rounded-btn border border-line px-1.5 py-0.5 text-[10px] font-medium text-muted duration transition-opacity ease-smooth ${showSearchHint ? 'opacity-100' : 'opacity-70'}`}>
            <Command className="w-2.5 h-2.5" />K
          </span>
        </button>

        <div className="pt-4 mt-2 border-t border-line">
          <div className="px-3 pb-2 text-xs font-semibold uppercase tracking-wide text-muted">Your projects</div>
          <div className="space-y-0.5">
            {projects.map(project => (
              <button
                key={project.id}
                onClick={() => onNavigate('kanban', project.id)}
                className={`flex w-full items-center gap-2.5 rounded-btn px-3 py-2 text-left text-sm duration transition-colors ease-smooth hover:bg-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  activeProjectId === project.id ? 'bg-bg font-semibold text-ink' : 'font-medium text-muted'
                }`}
              >
                <span className="h-2 w-2 flex-shrink-0 rounded-full" style={{ backgroundColor: project.color }} />
                <span className="truncate">{project.name}</span>
                <span className="ml-auto flex-shrink-0 rounded-full bg-pastel-gray px-1.5 py-0.5 text-[10px] font-semibold text-muted">
                  {taskCount(project)}
                </span>
              </button>
            ))}
          </div>
        </div>
      </nav>

      {user && (
        <div className="border-t border-line p-3">
          <div className="flex items-center gap-2.5 rounded-btn px-2 py-2">
            <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-accent text-xs font-bold text-ink">
              {initials(user.firstName, user.lastName)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium text-ink">{user.firstName} {user.lastName}</div>
            </div>
            <button
              onClick={logout}
              aria-label="Sign out"
              className="flex-shrink-0 rounded-btn p-1.5 text-muted duration transition-colors ease-smooth hover:bg-bg hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </aside>
  );
}
