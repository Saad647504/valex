'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Search, Bell, Users } from 'lucide-react';

// App-wide utility icons (global search, notifications, people) - these
// used to only be reachable from the pre-sidebar "/" dashboard nav
// (deskscene.tsx), which is now retired. Separate from any page-local
// search/team tools (e.g. the board's own task search).
const TOP_BAR_ITEMS = [
  { href: '/app/search', label: 'Search', icon: Search },
  { href: '/app/notifications', label: 'Notifications', icon: Bell },
  { href: '/app/people', label: 'People', icon: Users },
] as const;

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function AppTopBar() {
  const pathname = usePathname();

  return (
    <div className="sticky top-0 z-30 flex items-center justify-end gap-1 border-b border-line bg-surface px-4 py-2 md:px-6">
      {TOP_BAR_ITEMS.map(item => {
        const active = isActive(pathname, item.href);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-label={item.label}
            className={`rounded-btn p-2 duration transition-colors ease-smooth focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
              active ? 'bg-cta/15 text-cta' : 'text-muted hover:bg-bg hover:text-ink'
            }`}
          >
            <Icon className="w-5 h-5" />
          </Link>
        );
      })}
    </div>
  );
}
