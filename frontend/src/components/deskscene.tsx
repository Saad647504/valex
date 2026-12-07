'use client';

import { Inter_Tight } from 'next/font/google';
const interTight = Inter_Tight({ subsets: ['latin'], weight: ['700', '800'] });

import Image, { type StaticImageData } from 'next/image';
import { useState, useEffect } from 'react';
import { useAuth } from '@/contexts/authcontext';
import { useProjects } from '@/contexts/projectcontext';
import { notificationsAPI } from '@/lib/api';
import { ChevronDown, User, Settings, LogOut, Bell, UserPlus, Sparkles, CheckCircle2, Clock, Users, Menu, X } from 'lucide-react';
import desk1 from '../images/deskfinal.png';
import tablet1 from '../images/tabletfinal.png';
import coffee from '../images/coffeecupfinal.png';
import headphones from '../images/headphonesfinal.png';
import stickynote from '../images/stickynotefinal.png';
import notepad from '../images/notepadfinal.png';
import LaptopScreen from '@/components/shared/laptopscreen';
import TeamMembersPopover from '@/components/team/teammemberspopover';

interface DeskSceneProps {
  onNavigate: (view: string) => void;
  isLoggedIn?: boolean;
}

interface DeskObjectConfig {
  id: string;
  image: StaticImageData;
  label: string;
  description: string;
  position: { top: string; left?: string; right?: string; width: string };
  rotate?: number;
  view: string;
}

const DESK_OBJECTS: DeskObjectConfig[] = [
  {
    id: 'notepad',
    image: notepad,
    label: 'Kanban Board',
    description: 'Drag-and-drop tasks, synced live across your team',
    position: { top: '52%', left: '5%', width: '26%' },
    view: 'projects',
  },
  {
    id: 'headphones',
    image: headphones,
    label: 'Focus Timer',
    description: 'Pomodoro sessions and deep-work tracking',
    position: { top: '14%', left: '12%', width: '16%' },
    rotate: 15,
    view: 'timer',
  },
  {
    id: 'coffee',
    image: coffee,
    label: 'AI Assistant',
    description: 'Ask for help with tasks, estimates and planning',
    position: { top: '17%', right: '16%', width: '10%' },
    view: 'ai',
  },
  {
    id: 'tablet',
    image: tablet1,
    label: 'Analytics',
    description: 'Progress and focus time across your projects',
    position: { top: '45%', right: '11.5%', width: '19%' },
    view: 'analytics',
  },
  {
    id: 'sticky',
    image: stickynote,
    label: 'Quick Notes',
    description: 'Jot down ideas before you lose them',
    position: { top: '83%', left: '30%', width: '7%' },
    view: 'notes',
  },
];

function DeskObjectButton({ object, onNavigate }: { object: DeskObjectConfig; onNavigate: (view: string) => void }) {
  const { image, label, description, position, rotate = 0 } = object;

  return (
    <button
      type="button"
      onClick={() => onNavigate(object.view)}
      aria-label={`${label} - ${description}`}
      className="group absolute cursor-pointer focus:outline-none"
      style={{
        top: position.top,
        left: position.left,
        right: position.right,
        width: position.width,
      }}
    >
      <div
        className="relative w-full motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-smooth group-hover:-translate-y-[6%] group-hover:scale-[1.04] group-focus-visible:-translate-y-[6%] group-focus-visible:scale-[1.04]"
        style={{ transform: rotate ? `rotate(${rotate}deg)` : undefined }}
      >
        <Image
          src={image}
          alt=""
          width={400}
          height={400}
          className="w-full h-auto object-contain motion-safe:transition-[filter] motion-safe:duration-200 drop-shadow-[0_6px_14px_rgba(0,0,0,0.35)] group-hover:drop-shadow-[0_10px_22px_rgba(232,168,85,0.4)] group-focus-visible:drop-shadow-[0_10px_22px_rgba(232,168,85,0.4)]"
          quality={90}
          sizes="(max-width: 1800px) 20vw, 280px"
        />
        <span className="pointer-events-none absolute -inset-2 rounded-card ring-2 ring-desk-amber opacity-0 group-focus-visible:opacity-100 transition-opacity duration-150" />
      </div>

      {/* Tooltip label - positioned relative to the button itself, never the viewport */}
      <span
        className="pointer-events-none absolute left-1/2 top-full z-30 mt-2 -translate-x-1/2 translate-y-1 whitespace-nowrap rounded-btn border border-desk-line bg-desk-surface px-2.5 py-1 text-xs font-medium text-desk-ink opacity-0 shadow-card motion-safe:transition-all motion-safe:duration-200 group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:opacity-100"
      >
        {label}
      </span>
    </button>
  );
}

function DeskObjectCard({ object, onNavigate }: { object: DeskObjectConfig; onNavigate: (view: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => onNavigate(object.view)}
      className="flex w-full items-center gap-4 rounded-card border border-desk-line bg-desk-surface p-4 text-left motion-safe:transition-colors motion-safe:duration-200 hover:bg-desk-surface/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-desk-amber"
    >
      <div className="relative h-14 w-14 flex-shrink-0">
        <Image src={object.image} alt="" fill className="object-contain" quality={90} sizes="56px" />
      </div>
      <div className="min-w-0">
        <div className={`text-sm font-bold text-desk-ink ${interTight.className}`}>{object.label}</div>
        <div className="mt-0.5 text-xs leading-snug text-desk-muted">{object.description}</div>
      </div>
    </button>
  );
}

export default function DeskScene({ onNavigate, isLoggedIn = false }: DeskSceneProps) {
  const [showProfileDropdown, setShowProfileDropdown] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showTeamPopover, setShowTeamPopover] = useState(false);
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [teamPopoverPosition, setTeamPopoverPosition] = useState({ top: 0, left: 0 });
  const [notifications, setNotifications] = useState<any[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loadingNotifications, setLoadingNotifications] = useState(false);
  const { user, logout } = useAuth();
  const { currentProject } = useProjects();

  const generateInitials = (firstName: string, lastName: string) => {
    return `${firstName.charAt(0)}${lastName.charAt(0)}`.toUpperCase();
  };

  const fetchNotifications = async () => {
    if (!user) return;

    setLoadingNotifications(true);
    try {
      const response = await notificationsAPI.getNotifications(false, 10);
      setNotifications(response.notifications || []);
      setUnreadCount(response.unreadCount || 0);
    } catch (error) {
      console.error('Failed to fetch notifications:', error);
      setNotifications([]);
    } finally {
      setLoadingNotifications(false);
    }
  };

  useEffect(() => {
    fetchNotifications();
  }, [user]);

  const formatTimeAgo = (dateStr: string) => {
    const now = new Date();
    const date = new Date(dateStr);
    const diffInMinutes = Math.floor((now.getTime() - date.getTime()) / (1000 * 60));

    if (diffInMinutes < 1) return 'Just now';
    if (diffInMinutes < 60) return `${diffInMinutes} min ago`;
    const diffInHours = Math.floor(diffInMinutes / 60);
    if (diffInHours < 24) return `${diffInHours} hr${diffInHours > 1 ? 's' : ''} ago`;
    const diffInDays = Math.floor(diffInHours / 24);
    return `${diffInDays} day${diffInDays > 1 ? 's' : ''} ago`;
  };

  const getNotificationIcon = (type: string) => {
    switch (type) {
      case 'TEAM_INVITE': return <UserPlus className="w-4 h-4 text-desk-amber" />;
      case 'AI_INSIGHT': return <Sparkles className="w-4 h-4 text-desk-amber" />;
      case 'TASK_COMPLETED': return <CheckCircle2 className="w-4 h-4 text-desk-amber" />;
      case 'TASK_ASSIGNED': return <User className="w-4 h-4 text-desk-amber" />;
      case 'SESSION_COMPLETED': return <Clock className="w-4 h-4 text-desk-amber" />;
      default: return <Bell className="w-4 h-4 text-desk-amber" />;
    }
  };

  const navLinks = [
    { label: 'People', view: 'people' },
    { label: 'Focus', view: 'timer' },
    { label: 'Search', view: 'search' },
  ];

  return (
    <div className={interTight.className}>
      {/* Header - always a dedicated bar, never overlaying the scene, so it never collides at any width */}
      <header className="sticky top-0 z-40 border-b border-desk-line bg-desk-bg/95 backdrop-blur">
        <div className="flex items-center justify-between px-4 sm:px-8 py-4">
          <h1 className="text-xl font-extrabold uppercase tracking-tight text-desk-ink">VALEX</h1>

          {/* Desktop nav */}
          <div className="hidden md:flex items-center gap-6">
            {navLinks.map(link => (
              <button
                key={link.view}
                onClick={() => onNavigate(link.view)}
                className="relative py-2 text-sm font-medium text-desk-muted motion-safe:transition-colors motion-safe:duration-150 hover:text-desk-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-desk-amber rounded-btn"
              >
                {link.label}
              </button>
            ))}

            {user && currentProject && (
              <button
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  setTeamPopoverPosition({ top: rect.bottom + window.scrollY + 8, left: rect.left + window.scrollX });
                  setShowTeamPopover(!showTeamPopover);
                }}
                className="flex items-center gap-1.5 py-2 text-sm font-medium text-desk-muted motion-safe:transition-colors motion-safe:duration-150 hover:text-desk-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-desk-amber rounded-btn"
              >
                <Users className="w-4 h-4" />
                Team
              </button>
            )}

            <div className="relative">
              <button
                onClick={() => setShowNotifications(!showNotifications)}
                aria-label="Notifications"
                className="relative p-2 text-desk-muted motion-safe:transition-colors motion-safe:duration-150 hover:text-desk-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-desk-amber rounded-btn"
              >
                <Bell className="w-5 h-5" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-desk-amber text-[10px] font-bold text-desk-bg">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              {showNotifications && (
                <div className="absolute right-0 top-full mt-2 w-80 rounded-card border border-desk-line bg-desk-surface shadow-card z-50">
                  <div className="border-b border-desk-line p-3">
                    <h3 className="text-sm font-bold text-desk-ink">Notifications</h3>
                  </div>
                  <div className="max-h-96 overflow-y-auto">
                    {loadingNotifications ? (
                      <div className="space-y-2 p-3">
                        {[0, 1, 2].map(i => (
                          <div key={i} className="h-12 animate-pulse rounded-btn bg-desk-line/40" />
                        ))}
                      </div>
                    ) : notifications.length === 0 ? (
                      <div className="p-6 text-center text-desk-muted text-sm">
                        <Bell className="w-6 h-6 mx-auto mb-2 opacity-50" />
                        No notifications yet
                      </div>
                    ) : (
                      notifications.map((notification, index) => (
                        <div
                          key={notification.id}
                          className={`p-3 motion-safe:transition-colors motion-safe:duration-150 ${index < notifications.length - 1 ? 'border-b border-desk-line' : ''} hover:bg-desk-line/20`}
                        >
                          <div className="flex items-start gap-3">
                            <div className="w-8 h-8 rounded-full border border-desk-line bg-desk-bg flex items-center justify-center flex-shrink-0">
                              {getNotificationIcon(notification.type)}
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className="text-sm text-desk-ink">{notification.message}</p>
                              <p className="text-xs text-desk-muted mt-1">{formatTimeAgo(notification.createdAt)}</p>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                  <div className="border-t border-desk-line p-3">
                    <button
                      onClick={() => { onNavigate('notifications'); setShowNotifications(false); }}
                      className="w-full text-center text-xs text-desk-amber hover:underline"
                    >
                      View all notifications
                    </button>
                  </div>
                </div>
              )}
            </div>

            {user ? (
              <div className="relative">
                <button
                  onClick={() => setShowProfileDropdown(!showProfileDropdown)}
                  className="flex items-center gap-2 rounded-btn border border-desk-line bg-desk-surface px-3 py-2 text-desk-ink motion-safe:transition-colors motion-safe:duration-150 hover:bg-desk-line/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-desk-amber"
                >
                  <div className="w-7 h-7 rounded-full bg-desk-amber flex items-center justify-center text-desk-bg text-xs font-bold overflow-hidden">
                    {user.avatar ? (
                      <img src={user.avatar} alt="" className="w-7 h-7 rounded-full object-cover" />
                    ) : (
                      generateInitials(user.firstName, user.lastName)
                    )}
                  </div>
                  <span className="text-sm font-medium">{user.firstName}</span>
                  <ChevronDown className={`w-4 h-4 text-desk-muted transition-transform duration-150 ${showProfileDropdown ? 'rotate-180' : ''}`} />
                </button>

                {showProfileDropdown && (
                  <div className="absolute right-0 top-full mt-2 w-60 rounded-card border border-desk-line bg-desk-surface shadow-card z-50">
                    <div className="border-b border-desk-line p-4">
                      <div className="text-sm font-bold text-desk-ink">{user.firstName} {user.lastName}</div>
                      <div className="text-xs text-desk-muted">{user.email}</div>
                    </div>
                    <div className="py-1">
                      <button
                        onClick={() => { onNavigate('profile'); setShowProfileDropdown(false); }}
                        className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-desk-muted hover:bg-desk-line/20 hover:text-desk-ink"
                      >
                        <Settings className="w-4 h-4" />
                        Account settings
                      </button>
                    </div>
                    <div className="border-t border-desk-line py-1">
                      <button
                        onClick={() => { logout(); setShowProfileDropdown(false); }}
                        className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-red-400 hover:bg-red-500/10"
                      >
                        <LogOut className="w-4 h-4" />
                        Sign out
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <button
                onClick={() => onNavigate('login')}
                className="rounded-btn bg-desk-amber px-4 py-2 text-sm font-bold text-desk-bg motion-safe:transition-opacity motion-safe:duration-150 hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-desk-amber"
              >
                Log in
              </button>
            )}
          </div>

          {/* Mobile: hamburger */}
          <button
            onClick={() => setShowMobileMenu(!showMobileMenu)}
            aria-label={showMobileMenu ? 'Close menu' : 'Open menu'}
            className="md:hidden p-2 text-desk-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-desk-amber rounded-btn"
          >
            {showMobileMenu ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
          </button>
        </div>

        {/* Mobile drawer */}
        {showMobileMenu && (
          <div className="md:hidden border-t border-desk-line bg-desk-bg px-4 py-3 space-y-1">
            {navLinks.map(link => (
              <button
                key={link.view}
                onClick={() => { onNavigate(link.view); setShowMobileMenu(false); }}
                className="block w-full rounded-btn px-3 py-2.5 text-left text-sm font-medium text-desk-ink hover:bg-desk-line/20"
              >
                {link.label}
              </button>
            ))}
            {user ? (
              <>
                <button
                  onClick={() => { onNavigate('notifications'); setShowMobileMenu(false); }}
                  className="block w-full rounded-btn px-3 py-2.5 text-left text-sm font-medium text-desk-ink hover:bg-desk-line/20"
                >
                  Notifications{unreadCount > 0 ? ` (${unreadCount})` : ''}
                </button>
                <button
                  onClick={() => { onNavigate('profile'); setShowMobileMenu(false); }}
                  className="block w-full rounded-btn px-3 py-2.5 text-left text-sm font-medium text-desk-ink hover:bg-desk-line/20"
                >
                  Account settings
                </button>
                <button
                  onClick={() => { logout(); setShowMobileMenu(false); }}
                  className="block w-full rounded-btn px-3 py-2.5 text-left text-sm font-medium text-red-400 hover:bg-red-500/10"
                >
                  Sign out
                </button>
              </>
            ) : (
              <button
                onClick={() => { onNavigate('login'); setShowMobileMenu(false); }}
                className="mt-2 block w-full rounded-btn bg-desk-amber px-3 py-2.5 text-center text-sm font-bold text-desk-bg"
              >
                Log in
              </button>
            )}
          </div>
        )}
      </header>

      {/* Desktop/tablet: the desk scene, percentage-positioned inside a fixed-aspect-ratio box so it scales without ever overlapping */}
      <div className="hidden md:block bg-desk-bg">
        <div className="relative mx-auto w-full" style={{ maxWidth: '1800px' }}>
          <div className="relative w-full aspect-[3/2] overflow-hidden">
            <Image
              src={desk1}
              alt=""
              fill
              className="object-cover object-[center_10%]"
              style={{ filter: 'sepia(0.65) saturate(0.65) hue-rotate(-25deg) brightness(0.95)' }}
              quality={90}
              priority
              sizes="(max-width: 1800px) 100vw, 1800px"
            />

            {/* Laptop screen overlay */}
            <div
              className="absolute z-20"
              style={{
                top: '22%',
                left: '33.9%',
                width: '30%',
                height: '26.9%',
                transform: 'perspective(1000px) rotateX(-10deg)',
              }}
            >
              <LaptopScreen />
            </div>

            {/* Warm ambient glow where the neon cyan/blue glow used to be */}
            <div
              className="absolute pointer-events-none"
              style={{
                top: '25%',
                left: '30%',
                width: '38%',
                height: '35%',
                background: 'radial-gradient(ellipse 60% 80% at center, rgba(232,168,85,0.10) 0%, rgba(232,168,85,0.04) 60%, transparent 100%)',
                filter: 'blur(15px)',
              }}
            />

            {DESK_OBJECTS.map(object => (
              <DeskObjectButton key={object.id} object={object} onNavigate={onNavigate} />
            ))}

            <div className="absolute bottom-0 left-0 right-0 h-24 bg-gradient-to-t from-desk-bg via-desk-bg/40 to-transparent pointer-events-none z-10" />
          </div>
        </div>
      </div>

      {/* Phone (<768px): vertical card grid, same objects, same warm-dark style - no squeezed scene */}
      <div className="md:hidden bg-desk-bg px-4 py-6">
        <div className="grid grid-cols-1 gap-3">
          {DESK_OBJECTS.map(object => (
            <DeskObjectCard key={object.id} object={object} onNavigate={onNavigate} />
          ))}
        </div>
      </div>

      {currentProject && (
        <TeamMembersPopover
          projectId={currentProject.id}
          isOpen={showTeamPopover}
          onClose={() => setShowTeamPopover(false)}
          position={teamPopoverPosition}
        />
      )}
    </div>
  );
}
