'use client';

import { Inter_Tight } from 'next/font/google';
const interTight = Inter_Tight({ subsets: ['latin'], weight: ['700', '800'] });

import Image, { type StaticImageData } from 'next/image';
import { useState, useEffect, useRef, useLayoutEffect } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { useAuth } from '@/contexts/authcontext';
import { useProjects } from '@/contexts/projectcontext';
import { useNotifications } from '@/contexts/notificationcontext';
import { notificationsAPI } from '@/lib/api';
import { ChevronDown, User, Settings, LogOut, Bell, UserPlus, Sparkles, CheckCircle2, Clock, Users, Menu, X, ArrowRight, Github } from 'lucide-react';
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
  /* Percentages of the 1536x1024 native canvas (the photo's own pixel
     dimensions) - converted directly from the original commit's fixed
     pixel positions/sizes, so they land in exactly the same place and
     at exactly the same size at any canvas scale. */
  position: { top: string; left?: string; right?: string; width: string; height: string };
  rotate?: number;
  view: string;
  /* Per-object hover motion, restored from the original desk scene - kept
     distinct per object instead of one shared hover because that variety
     (different lift heights, a bit of rotation on a couple of them) is
     what made the scene feel hand-tuned rather than templated. */
  hover: { y: number; scale: number; rotate?: number; duration: number };
  tap: { scale: number; y?: number; duration?: number };
  floatDelay: number;
  /* Objects in the lower half of the scene point their tooltip upward
     instead of downward - the tooltip needs room to escape the scene's
     own box (so it isn't clipped), and if it escaped downward there it
     would land behind the landing page content that follows. */
  tooltipSide: 'above' | 'below';
}

const EASE_DESK: [number, number, number, number] = [0.23, 1, 0.32, 1];

const DESK_OBJECTS: DeskObjectConfig[] = [
  {
    id: 'notepad',
    image: notepad,
    label: 'Kanban Board',
    description: 'Drag-and-drop tasks, synced live across your team',
    position: { top: '52%', left: '5%', width: '26%', height: '33.2%' },
    view: 'projects',
    hover: { y: -15, scale: 1.05, duration: 0.6 },
    tap: { scale: 0.95 },
    floatDelay: 0,
    tooltipSide: 'above',
  },
  {
    id: 'headphones',
    image: headphones,
    label: 'Focus Timer',
    description: 'Pomodoro sessions and deep-work tracking',
    position: { top: '14%', left: '12%', width: '15.6%', height: '23.4%' },
    rotate: 15,
    view: 'timer',
    hover: { y: -12, scale: 1.08, rotate: 15, duration: 0.6 },
    tap: { scale: 0.95 },
    floatDelay: 0.4,
    tooltipSide: 'below',
  },
  {
    id: 'coffee',
    image: coffee,
    label: 'AI Assistant',
    description: 'Ask for help with tasks, estimates and planning',
    position: { top: '17%', right: '16%', width: '9.8%', height: '14.6%' },
    view: 'ai',
    hover: { y: -15, scale: 1.1, duration: 0.6 },
    tap: { scale: 0.9 },
    floatDelay: 0.8,
    tooltipSide: 'below',
  },
  {
    id: 'tablet',
    image: tablet1,
    label: 'Analytics',
    description: 'Progress and focus time across your projects',
    position: { top: '45%', right: '11.5%', width: '18.9%', height: '28.3%' },
    view: 'analytics',
    hover: { y: -25, scale: 1.02, duration: 0.8 },
    tap: { scale: 0.98, y: -20, duration: 0.2 },
    floatDelay: 1.2,
    tooltipSide: 'above',
  },
  {
    id: 'sticky',
    image: stickynote,
    label: 'Quick Notes',
    description: 'Jot down ideas before you lose them',
    position: { top: '83%', left: '30%', width: '6.5%', height: '9.8%' },
    view: 'notes',
    hover: { y: -10, scale: 1.1, rotate: 5, duration: 0.5 },
    tap: { scale: 0.9 },
    floatDelay: 1.6,
    tooltipSide: 'above',
  },
];

function DeskObjectButton({ object, onNavigate }: { object: DeskObjectConfig; onNavigate: (view: string) => void }) {
  const { image, label, description, position, rotate = 0, hover, tap, floatDelay, tooltipSide } = object;
  const shouldReduceMotion = useReducedMotion();
  const isBelow = tooltipSide === 'below';

  return (
    <motion.button
      type="button"
      onClick={() => onNavigate(object.view)}
      aria-label={`${label} - ${description}`}
      className="group absolute cursor-pointer focus:outline-none hover:z-40 focus-visible:z-40"
      style={{ top: position.top, left: position.left, right: position.right, width: position.width, height: position.height }}
    >
      {/* Rotation/lift/scale live on this inner wrapper, not the button
          itself - headphones and the sticky note have a resting tilt, and
          if the button root rotated, the tooltip (a sibling below, anchored
          to the button's own untilted box) would inherit that tilt too and
          render with slanted text. */}
      <motion.div
        className="relative w-full h-full"
        initial={{ rotate }}
        animate={
          shouldReduceMotion
            ? { rotate }
            : { y: [0, -6, 0], rotate }
        }
        transition={
          shouldReduceMotion
            ? undefined
            : { y: { duration: 3.6, repeat: Infinity, ease: 'easeInOut', delay: floatDelay } }
        }
        whileHover={{
          y: hover.y,
          scale: hover.scale,
          rotate: hover.rotate ?? rotate,
          transition: { duration: hover.duration, ease: EASE_DESK },
        }}
        whileTap={{
          scale: tap.scale,
          y: tap.y,
          rotate: hover.rotate ?? rotate,
          transition: { duration: tap.duration ?? 0.2, ease: EASE_DESK },
        }}
      >
        <Image
          src={image}
          alt=""
          fill
          className="object-contain motion-safe:transition-[filter] motion-safe:duration-200 drop-shadow-[0_6px_14px_rgba(0,0,0,0.35)] group-hover:drop-shadow-[0_10px_22px_rgba(232,168,85,0.45)] group-focus-visible:drop-shadow-[0_10px_22px_rgba(232,168,85,0.45)]"
          quality={90}
          sizes="(max-width: 1400px) 20vw, 280px"
        />
        <span className="pointer-events-none absolute -inset-2 rounded-card ring-2 ring-desk-amber opacity-0 group-focus-visible:opacity-100 transition-opacity duration-150" />
      </motion.div>

      {/* Tooltip card - anchored to the button itself (never the viewport, so it
          can't fly off-screen at narrow widths), restoring the original's
          underline-expand link and arrow-nudge micro-interaction. */}
      <div
        className={`pointer-events-none absolute left-1/2 z-30 w-48 -translate-x-1/2 scale-[0.92] opacity-0 motion-safe:transition-all motion-safe:duration-200 motion-safe:ease-smooth group-hover:translate-y-0 group-hover:scale-100 group-hover:opacity-100 group-hover:pointer-events-auto group-focus-visible:translate-y-0 group-focus-visible:scale-100 group-focus-visible:opacity-100 ${
          isBelow ? 'top-full mt-3 -translate-y-1.5' : 'bottom-full mb-3 translate-y-1.5'
        }`}
      >
        <div className="rounded-card border border-desk-line bg-desk-surface p-3 text-left shadow-card">
          <div className="text-xs font-bold text-desk-ink">{label}</div>
          <p className="mt-1 text-[11px] leading-relaxed text-desk-muted">{description}</p>
          <div className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-desk-amber">
            <span className="relative">
              Open
              <span className="absolute bottom-0 left-0 h-px w-0 bg-desk-amber transition-all duration-200 group-hover:w-full" />
            </span>
            <ArrowRight className="h-3 w-3 transition-transform duration-200 group-hover:translate-x-1" />
          </div>
        </div>
      </div>
    </motion.button>
  );
}

function DeskObjectCard({ object, onNavigate, index }: { object: DeskObjectConfig; onNavigate: (view: string) => void; index: number }) {
  return (
    <motion.button
      type="button"
      onClick={() => onNavigate(object.view)}
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: index * 0.06, ease: EASE_DESK }}
      whileTap={{ scale: 0.98 }}
      className="flex w-full items-center gap-4 rounded-card border border-desk-line bg-desk-surface p-4 text-left motion-safe:transition-colors motion-safe:duration-200 hover:bg-desk-surface/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-desk-amber"
    >
      <div className="relative h-14 w-14 flex-shrink-0">
        <Image src={object.image} alt="" fill className="object-contain" quality={90} sizes="56px" />
      </div>
      <div className="min-w-0">
        <div className={`text-sm font-bold text-desk-ink ${interTight.className}`}>{object.label}</div>
        <div className="mt-0.5 text-xs leading-snug text-desk-muted">{object.description}</div>
      </div>
    </motion.button>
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
  const [demoLoading, setDemoLoading] = useState(false);
  const [laptopPhase, setLaptopPhase] = useState<'boot' | 'board' | 'timer' | 'analytics' | 'ai'>('boot');
  const { user, logout, demoLogin } = useAuth();
  const { currentProject } = useProjects();
  const { error: notifyError } = useNotifications();

  const handleTryDemo = async () => {
    setDemoLoading(true);
    try {
      await demoLogin();
      onNavigate('projects');
    } catch {
      notifyError('Demo unavailable', 'Could not start the demo right now. Please try again.', { variant: 'center', duration: 2600 });
    } finally {
      setDemoLoading(false);
    }
  };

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

  // Measured (not guessed) so the scene's "fit below the nav" math is exact
  // regardless of font-loading/zoom/OS differences that change the real
  // header height by a few pixels.
  const headerRef = useRef<HTMLElement>(null);
  const [navHeight, setNavHeight] = useState(65);

  useLayoutEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const update = () => setNavHeight(el.offsetHeight);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div className={interTight.className}>
      {/* Header - always a dedicated bar, never overlaying the scene, so it never collides at any width */}
      <header ref={headerRef} className="sticky top-0 z-40 border-b border-desk-line bg-desk-bg/95 backdrop-blur">
        <div className="flex items-center justify-between px-4 sm:px-8 py-4">
          <h1 className="text-xl font-extrabold uppercase tracking-tight text-desk-ink">VALEX</h1>

          {/* Desktop nav - signed-out visitors only see GitHub + Log in; the
              rest only makes sense once there's an account/project/inbox
              behind it */}
          <div className="hidden md:flex items-center gap-6">
            {user && navLinks.map(link => (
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

            {user && (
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

              <AnimatePresence>
                {showNotifications && (
                  <motion.div
                    initial={{ opacity: 0, y: -8, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -8, scale: 0.97 }}
                    transition={{ duration: 0.18, ease: EASE_DESK }}
                    className="absolute right-0 top-full mt-2 w-80 rounded-card border border-desk-line bg-desk-surface shadow-card z-50"
                  >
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
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
            )}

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

                <AnimatePresence>
                  {showProfileDropdown && (
                    <motion.div
                      initial={{ opacity: 0, y: -8, scale: 0.97 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -8, scale: 0.97 }}
                      transition={{ duration: 0.18, ease: EASE_DESK }}
                      className="absolute right-0 top-full mt-2 w-60 rounded-card border border-desk-line bg-desk-surface shadow-card z-50"
                    >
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
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            ) : (
              <>
                <a
                  href="https://github.com/Saad647504/valex"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 py-2 text-sm font-medium text-desk-muted motion-safe:transition-colors motion-safe:duration-150 hover:text-desk-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-desk-amber rounded-btn"
                >
                  <Github className="w-4 h-4" />
                  GitHub
                </a>
                <button
                  onClick={() => onNavigate('login')}
                  className="rounded-btn bg-desk-amber px-4 py-2 text-sm font-bold text-desk-bg motion-safe:transition-opacity motion-safe:duration-150 hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-desk-amber"
                >
                  Log in
                </button>
              </>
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
        <AnimatePresence>
          {showMobileMenu && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.22, ease: EASE_DESK }}
              className="md:hidden overflow-hidden border-t border-desk-line bg-desk-bg"
            >
              <div className="px-4 py-3 space-y-1">
              {user && navLinks.map(link => (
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
                <>
                  <a
                    href="https://github.com/Saad647504/valex"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-2 w-full rounded-btn px-3 py-2.5 text-left text-sm font-medium text-desk-ink hover:bg-desk-line/20"
                  >
                    <Github className="w-4 h-4" />
                    GitHub
                  </a>
                  <button
                    onClick={() => { onNavigate('login'); setShowMobileMenu(false); }}
                    className="mt-2 block w-full rounded-btn bg-desk-amber px-3 py-2.5 text-center text-sm font-bold text-desk-bg"
                  >
                    Log in
                  </button>
                </>
              )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      {/* Desktop/tablet: a fixed 3:2 canvas (the photo's own ratio) scaled
          to always fit entirely below the nav, at any viewport size - width
          is min(100vw, available-height * 1.5), so it's never cropped and
          never needs the page to scroll to see the whole scene. Everything
          inside is positioned in % of this canvas, so it all scales together. */}
      <div className="hidden md:flex justify-center bg-desk-bg" style={{ height: `calc(100dvh - ${navHeight}px)` }}>
        <div
          className="relative"
          style={{ width: `min(100vw, calc((100dvh - ${navHeight}px) * 1.5))`, aspectRatio: '3 / 2' }}
        >
          <div className="relative w-full h-full overflow-hidden">
            <Image
              src={desk1}
              alt=""
              fill
              className="object-cover object-[center_18%]"
              style={{ filter: 'sepia(0.65) saturate(0.65) hue-rotate(-25deg) brightness(0.95)' }}
              quality={90}
              priority
              sizes="100vw"
            />

            {/* Laptop screen overlay - the box is measured directly from the
                source photo's pixels (the screen's dark region starts/ends
                at x=507-996, y=180-459 out of the 1536x1024 image), and the
                content inside maps onto its exact 4 corners via a computed
                matrix3d rather than an approximate rotateX tilt - no extra
                3D transform needed here, the mapping is already precise. */}
            <div
              className="absolute z-20"
              style={{ top: '17.6%', left: '33%', width: '31.8%', height: '27.2%' }}
            >
              <LaptopScreen onPhaseChange={setLaptopPhase} />
            </div>

            {/* Warm ambient glow spilling from the screen onto the keyboard below it -
                cool during boot, warm once an app screen is showing. */}
            <div
              className="absolute pointer-events-none motion-safe:transition-colors"
              style={{
                top: '20%',
                left: '27%',
                width: '44%',
                height: '42%',
                transitionDuration: '1200ms',
                background: laptopPhase === 'boot'
                  ? 'radial-gradient(ellipse 60% 80% at center, rgba(180,200,220,0.08) 0%, rgba(180,200,220,0.03) 60%, transparent 100%)'
                  : 'radial-gradient(ellipse 60% 80% at center, rgba(232,168,85,0.10) 0%, rgba(232,168,85,0.04) 60%, transparent 100%)',
                filter: 'blur(15px)',
              }}
            />

            {/* Corner fades - the source photo has two thin diagonal light
                lines baked into its pixels near the bottom corners; nothing
                interactive sits out there, so darkening those corners to
                match the surrounding desk removes them without touching
                the actual desk objects. */}
            <div
              className="absolute pointer-events-none"
              style={{ top: 0, left: 0, width: '11%', height: '78%', backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)' }}
            />
            <div
              className="absolute pointer-events-none"
              style={{ top: 0, right: 0, width: '12%', height: '88%', backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)' }}
            />

            {DESK_OBJECTS.map(object => (
              <DeskObjectButton key={object.id} object={object} onNavigate={onNavigate} />
            ))}
          </div>
        </div>
      </div>

      {/* Phone (<768px): hero copy first, then the objects become a card grid */}
      <div className="md:hidden bg-desk-bg px-4 py-8">
        <h1 className="font-heading font-extrabold tracking-tight text-desk-ink leading-[1.05] text-[2.5rem]">
          VALEX
        </h1>
        <p className="mt-2 text-desk-muted text-base max-w-[32ch]">
          Real-time project boards for small teams
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            onClick={handleTryDemo}
            disabled={demoLoading}
            className="rounded-btn bg-desk-amber px-5 py-2.5 text-sm font-bold text-desk-bg motion-safe:transition-opacity motion-safe:duration-150 hover:opacity-90 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-desk-amber"
          >
            {demoLoading ? 'Loading demo...' : 'Try demo'}
          </button>
          <button
            onClick={() => onNavigate('login')}
            className="rounded-btn border border-desk-line px-5 py-2.5 text-sm font-bold text-desk-ink motion-safe:transition-colors motion-safe:duration-150 hover:bg-desk-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-desk-amber"
          >
            Sign in
          </button>
          <a
            href="https://github.com/Saad647504/valex"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2 rounded-btn px-3 py-2.5 text-sm font-medium text-desk-muted motion-safe:transition-colors motion-safe:duration-150 hover:text-desk-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-desk-amber"
          >
            <Github className="w-4 h-4" />
            GitHub
          </a>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-3">
          {DESK_OBJECTS.map((object, index) => (
            <DeskObjectCard key={object.id} object={object} onNavigate={onNavigate} index={index} />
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
