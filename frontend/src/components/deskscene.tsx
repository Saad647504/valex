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
import { ChevronDown, User, Settings, LogOut, Bell, UserPlus, Sparkles, CheckCircle2, Clock, Users, Menu, X, ArrowRight, Github, LayoutGrid, BarChart3, StickyNote, type LucideIcon } from 'lucide-react';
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
  icon: LucideIcon;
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
  /* Max px shift applied by the mouse-parallax effect - lighter/closer-
     feeling objects (coffee, tablet) move more than heavier/anchored ones
     (notepad, sticky note). */
  parallaxDepth: number;
}

const EASE_DESK: [number, number, number, number] = [0.23, 1, 0.32, 1];

// deskfinal.png's own native, unmodified size - the stage below is sized
// to height:100% + this aspect-ratio, so the photo is always shown whole
// (scaled to fit the available height), centered, never cropped.
const DESK_IMG_RATIO = '1536 / 1024';

// The photo's own darkest corners, sampled directly from its pixels - used
// to fill the space outside the centered photo on wide screens so there's
// no visible box around it, just more of the same dark room.
const DESK_DARK_BG = '#000000';

const DESK_OBJECTS: DeskObjectConfig[] = [
  {
    id: 'notepad',
    image: notepad,
    icon: LayoutGrid,
    label: 'Kanban Board',
    description: 'Drag-and-drop tasks, synced live across your team',
    position: { top: '52%', left: '5%', width: '26%', height: '33.2%' },
    view: 'projects',
    hover: { y: -15, scale: 1.05, duration: 0.6 },
    tap: { scale: 0.95 },
    floatDelay: 0,
    tooltipSide: 'above',
    parallaxDepth: 4,
  },
  {
    id: 'headphones',
    image: headphones,
    icon: Clock,
    label: 'Focus Timer',
    description: 'Pomodoro sessions and deep-work tracking',
    position: { top: '14%', left: '12%', width: '15.6%', height: '23.4%' },
    rotate: 15,
    view: 'timer',
    hover: { y: -12, scale: 1.08, rotate: 15, duration: 0.6 },
    tap: { scale: 0.95 },
    floatDelay: 0.4,
    tooltipSide: 'below',
    parallaxDepth: 7,
  },
  {
    id: 'coffee',
    image: coffee,
    icon: Sparkles,
    label: 'AI Assistant',
    description: 'Ask for help with tasks, estimates and planning',
    position: { top: '17%', right: '16%', width: '9.8%', height: '14.6%' },
    view: 'ai',
    hover: { y: -15, scale: 1.1, duration: 0.6 },
    tap: { scale: 0.9 },
    floatDelay: 0.8,
    tooltipSide: 'below',
    parallaxDepth: 8,
  },
  {
    id: 'tablet',
    image: tablet1,
    icon: BarChart3,
    label: 'Analytics',
    description: 'Progress and focus time across your projects',
    position: { top: '45%', right: '11.5%', width: '18.9%', height: '28.3%' },
    view: 'analytics',
    hover: { y: -25, scale: 1.02, duration: 0.8 },
    tap: { scale: 0.98, y: -20, duration: 0.2 },
    floatDelay: 1.2,
    tooltipSide: 'above',
    parallaxDepth: 3,
  },
  {
    id: 'sticky',
    image: stickynote,
    icon: StickyNote,
    label: 'Quick Notes',
    description: 'Jot down ideas before you lose them',
    position: { top: '83%', left: '30%', width: '6.5%', height: '9.8%' },
    view: 'notes',
    hover: { y: -10, scale: 1.1, rotate: 5, duration: 0.5 },
    tap: { scale: 0.9 },
    floatDelay: 1.6,
    tooltipSide: 'above',
    parallaxDepth: 5,
  },
];

function DeskObjectButton({
  object,
  onNavigate,
  isDimmed,
  onHoverChange,
  parallax,
}: {
  object: DeskObjectConfig;
  onNavigate: (view: string) => void;
  isDimmed: boolean;
  onHoverChange: (hovering: boolean) => void;
  parallax: { x: number; y: number };
}) {
  const { image, icon: Icon, label, description, position, rotate = 0, hover, tap, floatDelay, tooltipSide, parallaxDepth } = object;
  const shouldReduceMotion = useReducedMotion();
  const isBelow = tooltipSide === 'below';
  const [active, setActive] = useState(false);

  const activate = () => { setActive(true); onHoverChange(true); };
  const deactivate = () => { setActive(false); onHoverChange(false); };

  return (
    <motion.button
      type="button"
      onClick={() => onNavigate(object.view)}
      onMouseEnter={activate}
      onMouseLeave={deactivate}
      onFocus={activate}
      onBlur={deactivate}
      aria-label={`${label} - ${description}`}
      animate={{ opacity: isDimmed ? 0.55 : 1 }}
      transition={{ duration: 0.2 }}
      className="group absolute cursor-pointer focus:outline-none hover:z-40 focus-visible:z-40"
      style={{
        top: position.top,
        left: position.left,
        right: position.right,
        width: position.width,
        height: position.height,
        transform: shouldReduceMotion ? undefined : `translate3d(${parallax.x * parallaxDepth}px, ${parallax.y * parallaxDepth}px, 0)`,
        transition: 'transform 0.3s ease-out',
      }}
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
            : { y: [0, -2, 0], rotate }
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
        {/* Soft amber rim light behind the object, only while hovered/focused */}
        <motion.div
          className="pointer-events-none absolute -inset-4 rounded-full"
          style={{ background: 'radial-gradient(ellipse 60% 60% at center, rgba(232,168,85,0.35) 0%, transparent 70%)' }}
          animate={{ opacity: active ? 1 : 0 }}
          transition={{ duration: 0.2 }}
        />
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

      {/* Tooltip card - anchored to the button itself (never the viewport, so
          it can't fly off-screen at narrow widths). Compact, with a small
          icon tile, a pointer arrow toward the object, and a real spring-in. */}
      <AnimatePresence>
        {active && (
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: isBelow ? -6 : 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: isBelow ? -6 : 6 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className={`pointer-events-none absolute left-1/2 z-30 -translate-x-1/2 ${
              isBelow ? 'top-full mt-3' : 'bottom-full mb-3'
            }`}
            style={{ width: 240 }}
          >
            <div className="relative rounded-[10px] border border-desk-line p-3 text-left shadow-card" style={{ background: '#1d1a17' }}>
              <div
                className={`absolute left-1/2 h-2.5 w-2.5 -translate-x-1/2 rotate-45 border border-desk-line ${isBelow ? '-top-[5px]' : '-bottom-[5px]'}`}
                style={{ background: '#1d1a17', zIndex: -1 }}
              />
              <div className="flex items-center gap-2">
                <div className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md" style={{ background: 'rgba(232,168,85,0.16)' }}>
                  <Icon className="h-3.5 w-3.5 text-desk-amber" />
                </div>
                <div className="text-xs font-bold text-desk-ink">{label}</div>
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-desk-muted">{description}</p>
              <div className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-desk-amber">
                <span className="relative">
                  Open
                  <span className="absolute bottom-0 left-0 h-px w-full bg-desk-amber" />
                </span>
                <motion.span animate={{ x: [0, 3, 0] }} transition={{ duration: 1.1, repeat: Infinity, ease: 'easeInOut' }}>
                  <ArrowRight className="h-3 w-3" />
                </motion.span>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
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
  const [hoveredObjectId, setHoveredObjectId] = useState<string | null>(null);
  // Normalized -0.5..0.5 cursor offset from the scene's own center, used for
  // the subtle mouse-parallax on desk objects. Never set on touch devices
  // (they don't dispatch mousemove), and ignored entirely when the viewer
  // prefers reduced motion.
  const [parallax, setParallax] = useState({ x: 0, y: 0 });
  const [hasScrolled, setHasScrolled] = useState(false);
  const shouldReduceMotion = useReducedMotion();

  const handleSceneMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (shouldReduceMotion) return;
    const rect = e.currentTarget.getBoundingClientRect();
    setParallax({
      x: (e.clientX - rect.left) / rect.width - 0.5,
      y: (e.clientY - rect.top) / rect.height - 0.5,
    });
  };

  useEffect(() => {
    const onScroll = () => setHasScrolled(window.scrollY > 24);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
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

  const scrollLinks = [
    { label: 'Features', id: 'features' },
    { label: 'How it works', id: 'how-it-works' },
    { label: 'Built with', id: 'built-with' },
  ];

  const scrollToSection = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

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
        <div className="grid grid-cols-[auto_1fr_auto] items-center gap-4 px-4 sm:px-8 py-4">
          <h1 className="col-start-1 text-xl font-extrabold uppercase tracking-tight text-desk-ink">VALEX</h1>

          {/* Center: smooth-scroll links to the sections below the hero -
              only meaningful for signed-out visitors on the landing page. */}
          {!user && (
            <nav className="col-start-2 hidden lg:flex items-center justify-center gap-8">
              {scrollLinks.map(link => (
                <button
                  key={link.id}
                  onClick={() => scrollToSection(link.id)}
                  className="text-sm font-medium text-desk-muted motion-safe:transition-colors motion-safe:duration-150 hover:text-desk-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-desk-amber rounded-btn"
                >
                  {link.label}
                </button>
              ))}
            </nav>
          )}
          {user && <div className="col-start-2" />}

          {/* Desktop nav - signed-out visitors see center scroll-links +
              GitHub/Log in/Try demo; the rest only makes sense once there's
              an account/project/inbox behind it */}
          <div className="col-start-3 hidden md:flex items-center justify-end gap-6">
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
                <div className="group relative">
                  <a
                    href="https://github.com/Saad647504/valex"
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="View source on GitHub"
                    className="flex items-center p-2 text-desk-muted motion-safe:transition-colors motion-safe:duration-150 hover:text-desk-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-desk-amber rounded-btn"
                  >
                    <Github className="w-5 h-5" />
                  </a>
                  <span className="pointer-events-none absolute left-1/2 top-full z-10 mt-2 -translate-x-1/2 whitespace-nowrap rounded-btn border border-desk-line bg-desk-surface px-2.5 py-1 text-xs font-medium text-desk-ink opacity-0 shadow-card motion-safe:transition-opacity motion-safe:duration-150 group-hover:opacity-100">
                    View source
                  </span>
                </div>
                <button
                  onClick={() => onNavigate('login')}
                  className="py-2 text-sm font-medium text-desk-muted motion-safe:transition-colors motion-safe:duration-150 hover:text-desk-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-desk-amber rounded-btn"
                >
                  Log in
                </button>
                <button
                  onClick={handleTryDemo}
                  disabled={demoLoading}
                  className="rounded-btn bg-desk-amber px-4 py-2 text-sm font-bold text-desk-bg motion-safe:transition-opacity motion-safe:duration-150 hover:opacity-90 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-desk-amber"
                >
                  {demoLoading ? 'Loading...' : 'Try demo'}
                </button>
              </>
            )}
          </div>

          {/* Mobile: Try demo + hamburger, sharing the grid's right column */}
          <div className="col-start-3 justify-self-end flex items-center gap-2 md:hidden">
            {!user && (
              <button
                onClick={handleTryDemo}
                disabled={demoLoading}
                className="rounded-btn bg-desk-amber px-3 py-2 text-sm font-bold text-desk-bg motion-safe:transition-opacity motion-safe:duration-150 hover:opacity-90 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-desk-amber"
              >
                {demoLoading ? 'Loading...' : 'Try demo'}
              </button>
            )}
            <button
              onClick={() => setShowMobileMenu(!showMobileMenu)}
              aria-label={showMobileMenu ? 'Close menu' : 'Open menu'}
              className="p-2 text-desk-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-desk-amber rounded-btn"
            >
              {showMobileMenu ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>
        </div>

        {/* Mobile sheet - full height, slides in from the right, instead of
            a short dropdown, so it reads as its own screen rather than a
            cramped menu bar extension. */}
        <AnimatePresence>
          {showMobileMenu && (
            <>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                onClick={() => setShowMobileMenu(false)}
                className="md:hidden fixed inset-0 z-40 bg-black/40"
                style={{ top: navHeight }}
              />
              <motion.div
                initial={{ x: '100%' }}
                animate={{ x: 0 }}
                exit={{ x: '100%' }}
                transition={{ duration: 0.28, ease: EASE_DESK }}
                className="md:hidden fixed right-0 z-40 flex w-[85%] max-w-sm flex-col overflow-y-auto border-l border-desk-line bg-desk-bg"
                style={{ top: navHeight, height: `calc(100vh - ${navHeight}px)` }}
              >
              <div className="px-4 py-3 space-y-1">
              {!user && scrollLinks.map(link => (
                <button
                  key={link.id}
                  onClick={() => { scrollToSection(link.id); setShowMobileMenu(false); }}
                  className="block w-full rounded-btn px-3 py-2.5 text-left text-sm font-medium text-desk-ink hover:bg-desk-line/20"
                >
                  {link.label}
                </button>
              ))}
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
            </>
          )}
        </AnimatePresence>
      </header>

      {/* Desktop/tablet: the original photo, scaled to fit the available
          height and centered - never cropped, never stretched. On wide
          screens that leaves space on the sides; that space is filled with
          the photo's own darkest corner color (not a box, not a different
          image) and the photo's own left/right edges fade into it with a
          soft gradient, so it reads as more of the same dark room instead
          of a letterboxed frame. */}
      <div
        className="hidden md:block relative overflow-hidden"
        style={{ height: `calc(100dvh - ${navHeight}px)`, backgroundColor: DESK_DARK_BG }}
        onMouseMove={handleSceneMouseMove}
      >
        {/* The stage - sized to the photo's own unmodified 1536x1024 ratio
            via height:100% + aspect-ratio (width auto-derives). Every
            object/overlay below is positioned in % of this stage, so they
            land exactly where they always have on the original photo. */}
        <div
          className="absolute left-1/2 top-1/2 h-full -translate-x-1/2 -translate-y-1/2"
          style={{ aspectRatio: DESK_IMG_RATIO }}
        >
          {/* Only the photo itself is edge-faded - a ~10%-wide soft
              gradient on each side revealing the solid dark background
              behind it. Objects/laptop are siblings below, unmasked, so
              they're never faded regardless of how close to the edge they
              sit. */}
          <div
            className="absolute inset-0"
            style={{
              maskImage: 'linear-gradient(to right, transparent 0%, black 10%, black 90%, transparent 100%)',
              WebkitMaskImage: 'linear-gradient(to right, transparent 0%, black 10%, black 90%, transparent 100%)',
              maskSize: '100% 100%',
              WebkitMaskSize: '100% 100%',
              maskRepeat: 'no-repeat',
              WebkitMaskRepeat: 'no-repeat',
            }}
          >
            <Image
              src={desk1}
              alt=""
              fill
              className="object-cover"
              style={{ filter: 'sepia(0.65) saturate(0.65) hue-rotate(-25deg) brightness(0.95)' }}
              quality={90}
              priority
              sizes="100vw"
            />
          </div>

          {/* Laptop screen overlay - corners measured directly from the
              source photo's pixels. The content inside maps onto its exact
              4 corners via a computed matrix3d. */}
          <div
            className="absolute z-20"
            style={{ top: '17.6%', left: '33%', width: '31.8%', height: '27.2%' }}
          >
            <LaptopScreen onPhaseChange={setLaptopPhase} />
          </div>

          {/* Light spill from the screen - falls FORWARD only, onto the
              keyboard and the desk in front of the laptop, starting right
              at the lid's own bottom edge (44.8%) - never behind/around the
              lid itself, which would read as the lid glowing rather than
              the screen lighting what's in front of it. mix-blend-mode
              screen so it genuinely brightens the (desaturated) photo
              underneath instead of just painting a flat tint over it. */}
          <div
            className="absolute pointer-events-none motion-safe:transition-opacity"
            style={{
              top: '40%',
              left: '29%',
              width: '38%',
              height: '26%',
              transitionDuration: '700ms',
              opacity: laptopPhase === 'boot' ? 0.5 : 1,
              background: 'radial-gradient(ellipse 60% 55% at center, rgba(255,154,76,0.5) 0%, rgba(232,106,45,0.22) 55%, transparent 100%)',
              mixBlendMode: 'screen',
              filter: 'blur(18px)',
            }}
          />
          <div
            className="absolute pointer-events-none motion-safe:transition-opacity"
            style={{
              top: '43%',
              left: '22%',
              width: '52%',
              height: '34%',
              transitionDuration: '700ms',
              opacity: laptopPhase === 'boot' ? 0.4 : 0.85,
              background: 'radial-gradient(ellipse 60% 65% at center, rgba(232,168,85,0.22) 0%, rgba(232,168,85,0.08) 55%, transparent 100%)',
              mixBlendMode: 'screen',
              filter: 'blur(22px)',
            }}
          />

          {DESK_OBJECTS.map(object => (
            <DeskObjectButton
              key={object.id}
              object={object}
              onNavigate={onNavigate}
              isDimmed={hoveredObjectId !== null && hoveredObjectId !== object.id}
              onHoverChange={hovering => setHoveredObjectId(hovering ? object.id : null)}
              parallax={parallax}
            />
          ))}

          {/* Coffee steam - gentle looping wisps above the cup, independent
              of the object's own button/hover motion. Positioned in the
              same % coordinate space as the desk objects. */}
          {!shouldReduceMotion && (
            <div className="pointer-events-none absolute" style={{ top: '7%', right: '19.5%', width: '4%', height: '12%' }}>
              {[0, 1, 2].map(i => (
                <motion.div
                  key={i}
                  className="absolute bottom-0 rounded-full bg-white/25 blur-[3px]"
                  style={{ left: `${30 + i * 18}%`, width: 5, height: 14 }}
                  animate={{ y: [-4, -34], opacity: [0, 0.5, 0], scaleX: [1, 1.6] }}
                  transition={{ duration: 3.2, repeat: Infinity, ease: 'easeOut', delay: i * 1.05 }}
                />
              ))}
            </div>
          )}
        </div>

        {/* Lights-on intro - the scene starts dark and lights up over ~1s,
            like a desk lamp switching on, before the laptop sequence takes
            over as the focal point. */}
        {!shouldReduceMotion && (
          <motion.div
            initial={{ opacity: 1 }}
            animate={{ opacity: 0 }}
            transition={{ duration: 1, delay: 0.15, ease: 'easeInOut' }}
            className="pointer-events-none absolute inset-0 z-50 bg-desk-bg"
          />
        )}

        {/* Scroll cue - fades out once the visitor actually scrolls */}
        <motion.div
          className="pointer-events-none absolute inset-x-0 bottom-5 z-20 flex flex-col items-center gap-1.5"
          animate={{ opacity: hasScrolled ? 0 : 1 }}
          transition={{ duration: 0.3 }}
        >
          <span className="text-xs font-medium tracking-wide text-desk-muted">Scroll</span>
          <motion.div
            animate={shouldReduceMotion ? undefined : { y: [0, 5, 0] }}
            transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
          >
            <ChevronDown className="h-4 w-4 text-desk-muted" />
          </motion.div>
        </motion.div>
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

        {/* The laptop alone, same boot + swipe sequence as desktop - it
            carries its own bezel (no desk photo needed here), sized to the
            same proportions as the glass on desktop so nothing inside it
            needs a separate readable-at-small-size pass. */}
        <div className="relative mt-8 w-full" style={{ aspectRatio: '488 / 278' }}>
          <LaptopScreen onPhaseChange={setLaptopPhase} />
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
