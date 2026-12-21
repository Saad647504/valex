'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useRouter, usePathname } from 'next/navigation';
import { LayoutGrid, Clock, StickyNote, Bot, BarChart3, Settings, LogOut } from 'lucide-react';
import { useAuth } from '@/contexts/authcontext';

const NAV_ITEMS = [
  { href: '/app/board', label: 'Board', icon: LayoutGrid, shortcut: 'B' },
  { href: '/app/focus', label: 'Focus', icon: Clock, shortcut: 'F' },
  { href: '/app/notes', label: 'Notes', icon: StickyNote, shortcut: 'N' },
  { href: '/app/ai', label: 'AI', icon: Bot, shortcut: 'I' },
  { href: '/app/analytics', label: 'Analytics', icon: BarChart3, shortcut: 'A' },
] as const;

const SETTINGS_ITEM = { href: '/app/settings', label: 'Settings', icon: Settings } as const;

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

const initials = (firstName: string, lastName: string) => `${firstName.charAt(0)}${lastName.charAt(0)}`.toUpperCase();

export default function AppSidebar() {
  const router = useRouter();
  const pathname = usePathname();
  const { user, logout } = useAuth();

  // Same global letter shortcuts as the desk scene objects (B/F/N/I/A) so
  // muscle memory from the landing hero carries over into the app shell.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && /^(input|textarea|select)$/i.test(target.tagName)) return;
      if (target?.isContentEditable) return;
      const match = NAV_ITEMS.find(item => item.shortcut.toLowerCase() === e.key.toLowerCase());
      if (match) router.push(match.href);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [router]);

  const NavLink = ({ item, shortcut }: { item: { href: string; label: string; icon: typeof LayoutGrid }; shortcut?: string }) => {
    const active = isActive(pathname, item.href);
    const Icon = item.icon;
    return (
      <Link
        href={item.href}
        className={`flex items-center gap-2.5 rounded-btn px-3 py-2 text-sm font-medium duration transition-colors ease-smooth focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
          active ? 'bg-cta/15 text-cta' : 'text-ink hover:bg-bg'
        }`}
      >
        <Icon className={`w-4 h-4 ${active ? 'text-cta' : 'text-muted'}`} />
        {item.label}
        {shortcut && (
          <span className="ml-auto text-[10px] font-semibold text-muted">{shortcut}</span>
        )}
      </Link>
    );
  };

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="hidden md:flex w-64 flex-shrink-0 flex-col border-r border-line bg-surface h-screen sticky top-0">
        <div className="px-5 py-5 border-b border-line">
          <Link href="/app/board" className="text-lg font-extrabold tracking-tight text-ink font-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-btn">
            VALEX
          </Link>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {NAV_ITEMS.map(item => (
            <NavLink key={item.href} item={item} shortcut={item.shortcut} />
          ))}
          <div className="pt-4 mt-2 border-t border-line">
            <NavLink item={SETTINGS_ITEM} />
          </div>
        </nav>

        {user && (
          <div className="border-t border-line p-3">
            <div className="flex items-center gap-2.5 rounded-btn px-2 py-2">
              <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-cta text-xs font-bold text-white">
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

      {/* Mobile bottom tab bar */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 flex items-stretch justify-around border-t border-line bg-surface">
        {[...NAV_ITEMS, SETTINGS_ITEM].map(item => {
          const active = isActive(pathname, item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-medium duration transition-colors ease-smooth ${
                active ? 'text-cta' : 'text-muted'
              }`}
            >
              <Icon className="w-5 h-5" />
              {item.label}
            </Link>
          );
        })}
      </nav>
    </>
  );
}
