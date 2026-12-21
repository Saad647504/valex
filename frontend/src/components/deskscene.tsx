'use client';

import { Inter_Tight } from 'next/font/google';
const interTight = Inter_Tight({ subsets: ['latin'], weight: ['700', '800'] });

import Image, { type StaticImageData } from 'next/image';
import { useState, useEffect, useRef, useLayoutEffect } from 'react';
import { motion, AnimatePresence, useReducedMotion, useScroll, useTransform, useSpring, useMotionValueEvent, type MotionValue } from 'framer-motion';
import { useAuth } from '@/contexts/authcontext';
import { useProjects } from '@/contexts/projectcontext';
import { useNotifications } from '@/contexts/notificationcontext';
import { notificationsAPI } from '@/lib/api';
import { ChevronDown, User, Settings, LogOut, Bell, UserPlus, Sparkles, CheckCircle2, Clock, Users, Menu, X, ArrowRight, Github, LayoutGrid, BarChart3, StickyNote, Mouse, type LucideIcon } from 'lucide-react';
import desk1 from '../images/deskfinal.png';
export { desk1 };
import tablet1 from '../images/tabletfinal.png';
import coffee from '../images/coffeecupfinal.png';
import headphones from '../images/headphonesfinal.png';
import stickynote from '../images/stickynotefinal.png';
import notepad from '../images/notepadfinal.png';
import LaptopScreen, { type Phase as LaptopPhase, WELCOME_SEQUENCE_MS } from '@/components/shared/laptopscreen';
import TeamMembersPopover from '@/components/team/teammemberspopover';

interface DeskSceneProps {
  onNavigate: (view: string) => void;
  isLoggedIn?: boolean;
}

export interface DeskObjectConfig {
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
  /* The lift/scale themselves are now shared constants (OBJECT_HOVER_LIFT/
     SCALE below) - too much per-object variety there is what made the
     spotlight hover read as heavy. Rotation and timing still vary per
     object, which is enough on its own to keep the resting float feeling
     hand-placed rather than templated. */
  hover: { rotate?: number; duration: number };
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
  /* Responsive spread: -1 drifts left, +1 drifts right, 0 never moves (the
     laptop). maxSpreadPercent is this object's own safe ceiling (as a % of
     the photo's own width) - tuned per object so none of them ever reaches
     the desk's edge line, found empirically at the widest supported ratio
     rather than computed against the line's exact (photographed, slightly
     irregular) path. */
  spreadDirection: -1 | 0 | 1;
  maxSpreadPercent: number;
  /* Sticky sits in a genuine pinch point - headphones above, notepad
     below, the laptop to its right - with no strip directly above/below
     it tall enough for a caption. Flagging it anchors the caption level
     with sticky's own row instead, growing sideways into the one
     direction that actually has room (away from the laptop), rather than
     above/below it. */
  captionBeside?: boolean;
  /* Per-object escape hatches from the generic side/width rules below -
     only set when an object's immediate neighbor is close enough that the
     generic rule would run the caption straight into it. captionAnchor
     overrides the spreadDirection-derived growth direction (which side of
     the object's own box the caption grows away from); captionMaxWidth
     narrows the caption so it stops short of a neighbor instead of running
     past it; captionHeadlineSize shrinks the headline text itself for the
     tightest spots. */
  captionAnchor?: 'left' | 'right';
  captionMaxWidth?: number;
  captionHeadlineSize?: number;
  /* Extra px pulled back from the anchor edge - for when the object's own
     bounding box already overlaps a neighbor's in that direction (their
     boxes are closer together than either object's own visible pixels),
     so anchoring flush to the box edge isn't enough on its own. */
  captionEdgeInset?: number;
  /* Gap (px) between the object and an 'above'/'below' caption - default
     16. Coffee's 'above' caption needs a smaller one: it's close enough to
     the header that the default gap pushes its top right up against it. */
  captionGap?: number;
  /* Hover takeover: which laptop screen this object swipes in, and the
     editorial caption's own copy. Two objects (notepad and sticky) share
     the 'board' phase - the laptop only has 4 screens, and both are
     board-flavored features (kanban / team notes), so there's no separate
     screen to split them onto. */
  phase: LaptopPhase;
  number: string;
  headline: string;
  shortcutKey: string;
}

const EASE_DESK: [number, number, number, number] = [0.23, 1, 0.32, 1];

// ----------------------------------------------------------------------
// "The desk clears" - scroll-linked exit, driven by the hero's own scroll
// progress (0 at the top of the hero, 1 once it's fully scrolled past),
// smoothed with the same spring used for the lights-out overlay in
// realtimedive.tsx's HeroLightsOut so the two stay visually in lockstep
// even though each file computes its own progress independently (same
// target box, same offsets - see the handoff for why they're not wired
// through props). Objects fly outward like a camera push through the
// desk, each at its own direction/speed, fully gone (opacity 0) by 70%
// progress. No exact numbers were given for direction/distance beyond
// "fast"/"medium" - these are a reasonable reading of that, called out in
// the report.
const FLYOUT_END = 0.7;
const FLYOUT_CONFIG: Record<string, { dx: number; dy: number; distance: number }> = {
  headphones: { dx: -1, dy: -1, distance: 900 }, // up-left, fast
  coffee: { dx: 1, dy: -1, distance: 650 }, // up-right, medium
  notepad: { dx: -1, dy: 0, distance: 650 }, // left, medium
  sticky: { dx: -1, dy: 0, distance: 650 }, // left, medium
  tablet: { dx: 1, dy: 0, distance: 900 }, // right, fast
};

// Wraps a single desk object - fills the stage exactly (absolute inset-0)
// so the wrapped object's own top/left/width/height percentages keep
// resolving against the stage, not this wrapper, regardless of the
// transform this adds (a transformed element becomes a containing block
// for absolutely-positioned descendants, but only matters if this
// wrapper's own box doesn't already coincide with the stage's - inset-0
// guarantees it does). Reduced motion: no fly-out at all, just the plain
// object - the hero's own dark overlay fading in is already a "simple
// fade" on top of it.
function ObjectFlyOut({ id, progress, reduceMotion, children }: { id: string; progress: MotionValue<number>; reduceMotion: boolean; children: React.ReactNode }) {
  const cfg = FLYOUT_CONFIG[id];
  const x = useTransform(progress, [0, FLYOUT_END], [0, cfg.dx * cfg.distance], { clamp: true });
  const y = useTransform(progress, [0, FLYOUT_END], [0, cfg.dy * cfg.distance], { clamp: true });
  const scale = useTransform(progress, [0, FLYOUT_END], [1, 1.15], { clamp: true });
  const opacity = useTransform(progress, [0, FLYOUT_END], [1, 0], { clamp: true });

  // pointer-events-none here: this wrapper exists purely to give its
  // children's percentage top/left/width/height something to resolve
  // against (see comment above) - it covers the FULL stage, same as all 4
  // of its siblings do, so without this every one of the 5 full-stage
  // wrappers stacks on top of the other 4's real object buttons and only
  // the last one in DOM order ends up hoverable at all. The button itself
  // restores pointer-events-auto so it stays clickable/hoverable.
  if (reduceMotion) return <div className="absolute inset-0 pointer-events-none">{children}</div>;
  return (
    <motion.div className="absolute inset-0 pointer-events-none" style={{ x, y, scale, opacity }}>
      {children}
    </motion.div>
  );
}

// The laptop screen's own center, as a fraction of the stage - matches its
// fixed position/size below (top 17.6%, left 33%, width 31.8%, height
// 27.2%) exactly, since the trace line below needs to always point at it
// regardless of where the hovered object itself has drifted to.
const LAPTOP_CENTER_FRAC = { x: 0.33 + 0.318 / 2, y: 0.176 + 0.272 / 2 };

// Shared by the sharp photo AND its own hover-dim layer - the dim has to
// fade out over exactly the same zone the photo itself fades into the
// blurred extension, or the dim's own flat edge becomes a second, harder
// seam sitting right on top of the first (invisible at rest since nothing
// is dimmed yet, but a visible vertical line the instant anything is
// hovered).
export const EDGE_FADE_MASK = 'linear-gradient(to right, transparent 0%, black 10%, black 90%, transparent 100%)';

// deskfinal.png's own native, unmodified size - the stage below is sized
// to height:100% + this aspect-ratio, so the photo is always shown whole
// (scaled to fit the available height), centered, never cropped.
export const DESK_IMG_RATIO = '1536 / 1024';

// The photo's own darkest corners, sampled directly from its pixels - used
// to fill the space outside the centered photo on wide screens so there's
// no visible box around it, just more of the same dark room.
export const DESK_DARK_BG = '#000000';

// Discovery hint - shown once per visitor, timed to start right as the
// laptop's welcome screen hands off to the board screen: the desk objects
// light up in a short staggered sequence while a hint pill fades in,
// teaching first-time visitors the scene is interactive before they'd
// otherwise have to discover it by accident.
const DISCOVERY_SEEN_KEY = 'valex-discovery-seen';
const DISCOVERY_ORDER = ['headphones', 'notepad', 'coffee', 'tablet', 'sticky'];
const DISCOVERY_STEP_MS = 350;
const DISCOVERY_LIFT = -2;

export const DESK_OBJECTS: DeskObjectConfig[] = [
  {
    id: 'notepad',
    image: notepad,
    icon: LayoutGrid,
    label: 'Project Board',
    description: 'Drag-and-drop tasks, synced live across your team',
    position: { top: '52%', left: '5%', width: '26%', height: '33.2%' },
    view: 'projects',
    hover: { duration: 0.6 },
    tap: { scale: 0.95 },
    floatDelay: 0,
    tooltipSide: 'above',
    parallaxDepth: 4,
    spreadDirection: -1,
    maxSpreadPercent: 2,
    phase: 'board',
    number: '01',
    headline: 'Plan the whole sprint',
    shortcutKey: 'B',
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
    hover: { rotate: 15, duration: 0.6 },
    tap: { scale: 0.95 },
    floatDelay: 0.4,
    tooltipSide: 'below',
    parallaxDepth: 7,
    spreadDirection: -1,
    maxSpreadPercent: 5,
    // The generic rule grows this caption rightward (toward the laptop),
    // which runs straight into the sticky note sitting just below-right of
    // headphones. Anchoring it to headphones' own right edge and growing
    // left instead keeps it under headphones' own column - but headphones'
    // own bounding box already overlaps sticky's by ~20px (their real
    // pixels don't touch, just the boxes), so flush-to-edge still isn't
    // enough; the inset pulls the whole caption another 50px clear.
    captionAnchor: 'left',
    captionEdgeInset: 50,
    phase: 'timer',
    number: '02',
    headline: 'Stay in the zone',
    shortcutKey: 'F',
  },
  {
    id: 'coffee',
    image: coffee,
    icon: Sparkles,
    label: 'AI Assistant',
    description: 'Ask for help with tasks, estimates and planning',
    position: { top: '17%', right: '16%', width: '9.8%', height: '14.6%' },
    view: 'ai',
    hover: { duration: 0.6 },
    tap: { scale: 0.9 },
    floatDelay: 0.8,
    // 'below' used to run this caption's bottom edge straight into the
    // tablet, which sits just below-left of the coffee cup. There's plenty
    // of headroom above the cup (it already sits near the photo's own top
    // edge), so 'above' moves the caption into open space instead.
    tooltipSide: 'above',
    // Default 16px gap put this caption's top right at the header's bottom
    // edge - tighter gap pulls it back down a bit so it clears the header.
    captionGap: 8,
    parallaxDepth: 8,
    spreadDirection: 1,
    maxSpreadPercent: 4.5,
    phase: 'ai',
    number: '03',
    // One line, not two - this caption sits close enough to the header
    // that the extra line height from wrapping pushed its top above it at
    // shorter/laptop-sized viewports (1366x768 and similar).
    headline: 'Let AI handle it',
    shortcutKey: 'I',
  },
  {
    id: 'tablet',
    image: tablet1,
    icon: BarChart3,
    label: 'Analytics',
    description: 'Progress and focus time across your projects',
    position: { top: '45%', right: '11.5%', width: '18.9%', height: '28.3%' },
    view: 'analytics',
    hover: { duration: 0.8 },
    tap: { scale: 0.98, y: -20, duration: 0.2 },
    floatDelay: 1.2,
    tooltipSide: 'above',
    parallaxDepth: 3,
    spreadDirection: 1,
    maxSpreadPercent: 4.5,
    phase: 'analytics',
    number: '04',
    // Coffee sits only ~111px above tablet - "See where time really goes"
    // wrapped to 2 lines at the shared caption size, tall enough to dip
    // into coffee's own bottom edge. One line keeps every caption's font
    // identical while still clearing it.
    headline: 'Track your time',
    shortcutKey: 'A',
  },
  {
    id: 'sticky',
    image: stickynote,
    icon: StickyNote,
    label: 'Notes',
    description: 'Jot down ideas before you lose them',
    // On the desk, between the notepad and the laptop - clear of the
    // photo's own front desk-edge line (which the old bottom-of-frame spot
    // sat below, i.e. off the table entirely) and of both neighbors.
    position: { top: '40%', left: '25%', width: '6%', height: '8.5%' },
    rotate: -6,
    view: 'notes',
    hover: { rotate: -6, duration: 0.5 },
    tap: { scale: 0.9 },
    floatDelay: 1.6,
    tooltipSide: 'above',
    parallaxDepth: 5,
    spreadDirection: -1,
    maxSpreadPercent: 2,
    phase: 'board',
    number: '05',
    // Short enough to stay on one line at the shared caption size - the
    // full "Capture it before it's gone" wrapped to 2 lines, and that
    // extra height is what ran past the pinch point between headphones
    // and the notepad onto the notepad's own top edge. One line keeps
    // every caption's font/layout identical while still fitting here.
    headline: 'Quick capture',
    shortcutKey: 'N',
    captionBeside: true,
    captionMaxWidth: 150,
  },
];

// An object's own current center in actual stage pixels - accounts for its
// resting position AND however far the responsive spread has currently
// pushed it, so lines drawn to/from it (the trace, the remote leader line)
// never lag behind where it actually is.
function getObjectCenterPx(object: DeskObjectConfig, stageWidth: number, spreadT: number) {
  const stageHeight = stageWidth / 1.5;
  const widthFrac = parseFloat(object.position.width) / 100;
  const heightFrac = parseFloat(object.position.height) / 100;
  const topFrac = parseFloat(object.position.top) / 100;
  const baseCx = object.position.left !== undefined
    ? parseFloat(object.position.left) / 100 + widthFrac / 2
    : 1 - parseFloat(object.position.right ?? '0') / 100 - widthFrac / 2;
  const shiftFrac = object.spreadDirection * (object.maxSpreadPercent / 100) * spreadT;
  return {
    x: (baseCx + shiftFrac) * stageWidth,
    y: (topFrac + heightFrac / 2) * stageHeight,
  };
}

function TraceLine({ object, stageWidth, spreadT }: { object: DeskObjectConfig; stageWidth: number; spreadT: number }) {
  const stageHeight = stageWidth / 1.5;
  const { x: x1, y: y1 } = getObjectCenterPx(object, stageWidth, spreadT);
  const x2 = LAPTOP_CENTER_FRAC.x * stageWidth;
  const y2 = LAPTOP_CENTER_FRAC.y * stageHeight;
  const gradId = `trace-grad-${object.id}`;

  return (
    <motion.svg
      className="pointer-events-none absolute inset-0"
      style={{ zIndex: 30 }}
      width="100%"
      height="100%"
      viewBox={`0 0 ${stageWidth} ${stageHeight}`}
      preserveAspectRatio="none"
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.2 } }}
    >
      <defs>
        <linearGradient id={gradId} x1={x1} y1={y1} x2={x2} y2={y2} gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#e8a855" stopOpacity="0" />
          <stop offset="45%" stopColor="#f5c37a" stopOpacity="1" />
          <stop offset="100%" stopColor="#e8a855" stopOpacity="0" />
        </linearGradient>
      </defs>
      <motion.line
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke={`url(#${gradId})`}
        strokeWidth={2}
        strokeLinecap="round"
        initial={{ pathLength: 0, opacity: 1 }}
        animate={{ pathLength: 1, opacity: [1, 1, 0] }}
        transition={{ duration: 0.6, times: [0, 0.65, 1], ease: 'easeOut' }}
      />
    </motion.svg>
  );
}

// Subtle, uniform hover motion for every object - replaces the old
// per-object lift/scale values, which varied enough (some lifted 25px and
// scaled past 1.1x) to read as a heavy effect once combined with the
// spotlight. Rotation and timing still vary per object (that's what made
// the resting float feel hand-placed); the lift itself no longer does.
const OBJECT_HOVER_LIFT = -4;
const OBJECT_HOVER_SCALE = 1.03;

function DeskObjectButton({
  object,
  onNavigate,
  isDimmed,
  onHoverChange,
  parallax,
  spread,
  discoveryActive,
  paused,
}: {
  object: DeskObjectConfig;
  onNavigate: (view: string) => void;
  isDimmed: boolean;
  onHoverChange: (hovering: boolean) => void;
  parallax: { x: number; y: number };
  spread: { t: number; stageWidth: number };
  discoveryActive: boolean;
  paused: boolean;
}) {
  const { image, label, description, position, rotate = 0, hover, tap, floatDelay, tooltipSide, parallaxDepth, spreadDirection, maxSpreadPercent, number, headline, shortcutKey, captionBeside, captionAnchor, captionMaxWidth = 200, captionHeadlineSize = 26, captionEdgeInset = 0, captionGap = 16 } = object;
  const shouldReduceMotion = useReducedMotion();
  const isBelow = tooltipSide === 'below';
  // Which side of the object the caption grows into - toward the open desk
  // space between this object and the laptop by default, except where a
  // neighbor sits close enough on that side that an explicit captionAnchor
  // override is needed instead (see headphones).
  const captionSide: 'left' | 'right' = captionAnchor ?? (spreadDirection === -1 ? 'right' : 'left');
  const [active, setActive] = useState(false);
  const spreadOffsetPx = spreadDirection * (maxSpreadPercent / 100) * spread.stageWidth * spread.t;

  // Hover/focus is a no-op once `paused` (out of view, or the "desk
  // clears" transition has started past 5% scroll progress) - the object
  // is either offscreen or already flying out, neither of which should
  // pop a caption or light up the laptop screen.
  const activate = () => { if (paused) return; setActive(true); onHoverChange(true); };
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
      className="group absolute z-[11] cursor-pointer pointer-events-auto focus:outline-none hover:z-40 focus-visible:z-40"
      style={{
        top: position.top,
        left: position.left,
        right: position.right,
        width: position.width,
        height: position.height,
        transform: shouldReduceMotion ? `translate3d(${spreadOffsetPx}px, 0, 0)` : `translate3d(${parallax.x * parallaxDepth + spreadOffsetPx}px, ${parallax.y * parallaxDepth}px, 0)`,
        transition: 'transform 0.3s ease-out',
      }}
    >
      {/* Rotation/lift/scale live on this inner wrapper, not the button
          itself - headphones and the sticky note have a resting tilt, and
          if the button root rotated, the caption (a sibling below, anchored
          to the button's own untilted box) would inherit that tilt too and
          render with slanted text. */}
      <motion.div
        className="relative w-full h-full"
        initial={{ rotate }}
        animate={{
          rotate,
          // Discovery takes over the idle float's y value for its own brief
          // lift, then hands it back - the float loop restarting from its
          // own first frame on handoff reads as a natural settle, not a
          // glitch, since it's such a small/slow motion to begin with.
          y: discoveryActive ? DISCOVERY_LIFT : (shouldReduceMotion || paused ? 0 : [0, -2, 0]),
          filter: isDimmed ? 'brightness(0.65) blur(1px)' : 'brightness(1) blur(0px)',
        }}
        transition={{
          y: discoveryActive
            ? { duration: DISCOVERY_STEP_MS / 1000, ease: EASE_DESK }
            : (shouldReduceMotion ? undefined : { duration: 3.6, repeat: Infinity, ease: 'easeInOut', delay: floatDelay }),
          filter: { duration: 0.3 },
        }}
        whileHover={paused ? undefined : {
          y: OBJECT_HOVER_LIFT,
          scale: OBJECT_HOVER_SCALE,
          rotate: hover.rotate ?? rotate,
          transition: { duration: hover.duration, ease: EASE_DESK },
        }}
        whileTap={paused ? undefined : {
          scale: tap.scale,
          y: tap.y,
          rotate: hover.rotate ?? rotate,
          transition: { duration: tap.duration ?? 0.2, ease: EASE_DESK },
        }}
      >
        {/* Soft warm rim light - while hovered/focused, or briefly during
            the one-time discovery sequence. Low opacity, tight to the
            object, not a big glowing pool. */}
        <motion.div
          className="pointer-events-none absolute -inset-3 rounded-full"
          style={{ background: 'radial-gradient(ellipse 60% 60% at center, rgba(232,168,85,0.22) 0%, transparent 70%)' }}
          animate={{ opacity: active || discoveryActive ? 1 : 0 }}
          transition={{ duration: 0.25 }}
        />
        <Image
          src={image}
          alt=""
          fill
          /* One static drop-shadow, traced from the image's own alpha
             silhouette (so it follows each object's real shape instead of
             a generic blob) - small offset, soft blur, never swaps size/
             color on hover and never transitions, since a shadow that
             visibly grows or re-colors on hover reads as a second effect
             competing with the rim light above. */
          className="object-contain drop-shadow-[0_3px_6px_rgba(0,0,0,0.3)]"
          quality={90}
          sizes="(max-width: 1400px) 20vw, 280px"
        />
        <span className="pointer-events-none absolute -inset-2 rounded-card ring-2 ring-desk-amber opacity-0 group-focus-visible:opacity-100 transition-opacity duration-150" />
      </motion.div>

      {/* Editorial caption - no card/box, just type, sitting next to the
          object on whichever side actually has room for it. Every
          object's caption uses the exact same type scale and layout
          (number, headline, Open + shortcut row - no separate description
          line, which is what let coffee/tablet's captions run noticeably
          bigger than headphones/sticky's before) so they read as one
          consistent system instead of a few different card sizes.
          "Beside" (sticky) sits level with the object's own row and grows
          sideways instead of above/below it - the one spot it's not
          pinched between a neighbor in either vertical direction. */}
      <AnimatePresence>
        {active && (
          <motion.div
            initial={{ opacity: 0, y: isBelow ? -8 : 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: isBelow ? -8 : 8 }}
            transition={{ duration: shouldReduceMotion ? 0.15 : 0.4, ease: EASE_DESK }}
            className="pointer-events-none absolute z-30 text-left"
            style={{
              // "Beside" is vertically centered on the object's own row via
              // top:0 + bottom:0 + auto margins (the standard centering
              // trick for an absolutely positioned, auto-height box) instead
              // of top:0 alone, which let the headline's full height run
              // past the row and dip onto the notepad sitting just below.
              // Framer's own enter/exit slide still applies on top of this
              // via `transform` (a paint-only offset that doesn't affect
              // this layout-based centering), so the two don't conflict.
              ...(captionBeside
                ? { top: 0, bottom: 0, marginTop: 'auto', marginBottom: 'auto' }
                : isBelow ? { top: '100%', marginTop: captionGap } : { bottom: '100%', marginBottom: captionGap }),
              ...(captionBeside
                ? (spreadDirection === -1 ? { right: '100%', marginRight: 16 } : { left: '100%', marginLeft: 16 })
                : (captionSide === 'right' ? { left: 0 } : { right: 0, marginRight: captionEdgeInset })),
              width: 'max-content',
              maxWidth: captionMaxWidth,
            }}
          >
            {/* Leader line - 1px, from the object's edge to the caption */}
            <span
              className="absolute bg-desk-line"
              style={{
                ...(captionBeside
                  ? { width: 16, height: 1, top: '50%', marginTop: -0.5, ...(spreadDirection === -1 ? { right: -16 } : { left: -16 }) }
                  : { width: 1, height: captionGap, ...(isBelow ? { top: -captionGap } : { bottom: -captionGap }), ...(captionSide === 'right' ? { left: 0 } : { right: 0 }) }),
              }}
            />
            <div className="text-[13px] font-bold tracking-wide text-desk-amber">{number}</div>
            <div className={`mt-1 font-extrabold leading-[1.2] text-desk-ink ${interTight.className}`} style={{ fontSize: captionHeadlineSize }}>{headline}</div>
            <div className="mt-2 flex items-center gap-2">
              <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-desk-amber">
                Open
                <ArrowRight className="h-3 w-3" />
              </span>
              <kbd className="rounded-[4px] border border-desk-line bg-desk-surface px-1.5 py-0.5 text-[10px] font-bold text-desk-muted">
                {shortcutKey}
              </kbd>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.button>
  );
}

function DeskObjectCard({
  object,
  onNavigate,
  index,
  expanded,
  onToggle,
}: {
  object: DeskObjectConfig;
  onNavigate: (view: string) => void;
  index: number;
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: index * 0.06, ease: EASE_DESK }}
    >
      {/* Tapping shows the same editorial caption the desktop hover does,
          above the card - a second tap (or the Open link inside it)
          actually navigates, so a tap never surprises someone by
          immediately leaving the page. */}
      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.25, ease: EASE_DESK }}
            className="overflow-hidden"
          >
            <div className="rounded-card border border-desk-line bg-desk-surface px-4 pb-3 pt-3.5">
              <div className="text-[12px] font-bold tracking-wide text-desk-amber">{object.number}</div>
              <div className={`mt-1 text-[17px] font-extrabold leading-tight text-desk-ink ${interTight.className}`}>{object.headline}</div>
              <p className="mt-1 text-[13px] leading-snug text-desk-muted">{object.description}</p>
              <button
                type="button"
                onClick={() => onNavigate(object.view)}
                className="mt-2 inline-flex items-center gap-1 text-[13px] font-semibold text-desk-amber"
              >
                Open
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <motion.button
        type="button"
        onClick={onToggle}
        whileTap={{ scale: 0.98 }}
        aria-expanded={expanded}
        className={`flex w-full items-center gap-4 border border-desk-line bg-desk-surface p-4 text-left motion-safe:transition-colors motion-safe:duration-200 hover:bg-desk-surface/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-desk-amber ${expanded ? 'rounded-b-card border-t-0' : 'rounded-card'}`}
      >
        <div className="relative h-14 w-14 flex-shrink-0">
          <Image src={object.image} alt="" fill className="object-contain" quality={90} sizes="56px" />
        </div>
        <div className="min-w-0">
          <div className={`text-sm font-bold text-desk-ink ${interTight.className}`}>{object.label}</div>
          <div className="mt-0.5 text-xs leading-snug text-desk-muted">{object.description}</div>
        </div>
      </motion.button>
    </motion.div>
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
  const [laptopPhase, setLaptopPhase] = useState<LaptopPhase>('boot');
  const [hoveredObjectId, setHoveredObjectId] = useState<string | null>(null);
  const hoveredObject = DESK_OBJECTS.find(o => o.id === hoveredObjectId) ?? null;
  const [expandedMobileId, setExpandedMobileId] = useState<string | null>(null);
  const [discoveryHighlightId, setDiscoveryHighlightId] = useState<string | null>(null);
  const [discoveryPillVisible, setDiscoveryPillVisible] = useState(false);
  const discoveryDismissedRef = useRef(false);
  // Normalized -0.5..0.5 cursor offset from the scene's own center, used for
  // the subtle mouse-parallax on desk objects. Never set on touch devices
  // (they don't dispatch mousemove), and ignored entirely when the viewer
  // prefers reduced motion.
  const [parallax, setParallax] = useState({ x: 0, y: 0 });
  const [hasScrolled, setHasScrolled] = useState(false);
  const shouldReduceMotion = useReducedMotion();
  const sceneRef = useRef<HTMLDivElement>(null);
  // Pauses idle float / mousemove-parallax / the laptop's own cycling once
  // the hero scrolls out of view, so it's not animating for no one.
  const heroRootRef = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(true);
  useEffect(() => {
    const el = heroRootRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // "The desk clears" - the hero's own scroll progress (0 at its top, 1
  // once fully scrolled past), smoothed with the same spring config as
  // realtimedive.tsx's HeroLightsOut overlay so the fly-out/lights-off here
  // and the dark overlay fading in there move in lockstep. Reduced motion
  // uses the raw (unsmoothed) progress, matching the rest of the page.
  const { scrollYProgress: rawTransitionProgress } = useScroll({ target: heroRootRef, offset: ['start start', 'end start'] });
  const smoothedTransitionProgress = useSpring(rawTransitionProgress, { stiffness: 90, damping: 20, mass: 0.5 });
  const transitionProgress = shouldReduceMotion ? rawTransitionProgress : smoothedTransitionProgress;
  // Hover/parallax/idle-float disable past 5% progress - a one-time state
  // flip (not a re-render per scroll tick) since React only re-renders when
  // the boolean itself changes.
  const [transitionStarted, setTransitionStarted] = useState(false);
  useMotionValueEvent(transitionProgress, 'change', (v) => setTransitionStarted(v > 0.05));
  // Warm ambient light (the laptop's own light-spill onto the desk/keyboard)
  // fades out early, in step with the fly-out starting - 0.35 isn't given
  // an exact number in the brief either, called out in the report.
  const ambientFade = useTransform(transitionProgress, [0, 0.35], [1, 0], { clamp: true });
  // The laptop screen "sleeping" (fading to black) - finishes a little
  // after the ambient light does, before the objects have fully exited.
  const screenSleepOpacity = useTransform(transitionProgress, [0.15, 0.45], [0, 1], { clamp: true });

  const paused = !inView || transitionStarted;
  // 0 at the photo's native 1.5:1 ratio (no extra width to spread into), 1
  // at 2.2:1+ (full spread). stageWidth is the photo's own rendered pixel
  // width - it always equals the container's height * 1.5, never the
  // container's own (possibly much wider) width - since object positions
  // are all percentages of the photo/stage, the spread offset has to scale
  // with that, not with the outer container.
  const [spread, setSpread] = useState({ t: 0, stageWidth: 0 });

  // Discovery hint - once per visitor (localStorage-backed, never shown
  // again after the first dismissal), starts right as the laptop's welcome
  // screen would hand off to the board screen. Reduced motion skips the
  // object light-up sequence entirely and just shows the pill, on a short
  // fixed delay instead of waiting on a welcome screen that itself never
  // plays under reduced motion.
  useEffect(() => {
    let alreadySeen = false;
    try {
      alreadySeen = localStorage.getItem(DISCOVERY_SEEN_KEY) === '1';
    } catch {
      // Storage unavailable (private browsing, disabled, etc.) - treat as
      // not-yet-seen rather than failing the hint entirely.
    }
    if (alreadySeen) return;

    const startDelay = shouldReduceMotion ? 800 : WELCOME_SEQUENCE_MS;
    const timers: ReturnType<typeof setTimeout>[] = [];
    // Every callback re-checks the dismiss ref - an eager hover can land
    // between the effect scheduling these and them actually firing, and
    // without this guard a later timer would flip the just-dismissed pill
    // back on.
    timers.push(setTimeout(() => { if (!discoveryDismissedRef.current) setDiscoveryPillVisible(true); }, startDelay));

    if (!shouldReduceMotion) {
      DISCOVERY_ORDER.forEach((id, i) => {
        timers.push(setTimeout(() => { if (!discoveryDismissedRef.current) setDiscoveryHighlightId(id); }, startDelay + i * DISCOVERY_STEP_MS));
      });
      timers.push(setTimeout(() => setDiscoveryHighlightId(null), startDelay + DISCOVERY_ORDER.length * DISCOVERY_STEP_MS));
    }

    return () => timers.forEach(clearTimeout);
  }, [shouldReduceMotion]);

  const dismissDiscovery = () => {
    if (discoveryDismissedRef.current) return;
    discoveryDismissedRef.current = true;
    setDiscoveryPillVisible(false);
    try {
      localStorage.setItem(DISCOVERY_SEEN_KEY, '1');
    } catch {
      // Nothing more to do if storage is unavailable - it just reappears
      // next visit, which is an acceptable fallback, not a broken feature.
    }
  };

  useEffect(() => {
    const el = sceneRef.current;
    if (!el) return;
    const update = () => {
      const ratio = el.offsetWidth / el.offsetHeight;
      const t = Math.max(0, Math.min(1, (ratio - 1.5) / (2.2 - 1.5)));
      setSpread({ t, stageWidth: el.offsetHeight * 1.5 });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Working keyboard shortcuts for each object's caption chip (F/N/A/B/I) -
  // same destination as clicking the object itself. Ignored while the user
  // is actually typing somewhere, and while a modifier key is held, so this
  // never hijacks a real browser/OS shortcut.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && /^(input|textarea|select)$/i.test(target.tagName)) return;
      if (target?.isContentEditable) return;
      const match = DESK_OBJECTS.find(o => o.shortcutKey.toLowerCase() === e.key.toLowerCase());
      if (match) onNavigate(match.view);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onNavigate]);

  const handleSceneMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (shouldReduceMotion || paused) return;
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
    { label: 'Real-time', id: 'features' },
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
    <div ref={heroRootRef} className={interTight.className}>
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
          height and centered - never cropped, never stretched, and the
          desk's own baked-in edge lines are never touched. On wide screens
          that leaves space on the sides; that space is filled by stretching
          the photo's own edge column of pixels outward (so every row keeps
          the exact tone of that row's true edge) and blurring the result
          heavily, so there's no repeating texture - just a soft continuation
          of the same light. A vignette and a single grain layer sit over
          the whole hero (photo + extension together) so the two read as
          one image instead of a sharp photo pasted onto a blurred one. */}
      <div
        ref={sceneRef}
        className="hidden md:block relative overflow-hidden"
        style={{ height: `calc(100dvh - ${navHeight}px)`, backgroundColor: DESK_DARK_BG }}
        onMouseMove={handleSceneMouseMove}
      >
        {/* Left/right extensions - each wide enough to cover any realistic
            gap; where they're wider than the actual gap, the stage (which
            paints after/on top) simply covers the overlap. Each one zooms
            into just its own edge of the real photo (scaleX from that
            edge, not a crop of the middle), so the color/tone is genuinely
            the photo's own - just magnified and blurred, never repeated. */}
        <div className="absolute left-0 top-0 h-full overflow-hidden" style={{ width: '55%', filter: 'blur(50px)' }}>
          <div className="relative h-full w-full" style={{ transform: 'scaleX(24)', transformOrigin: 'left center' }}>
            <Image
              src={desk1}
              alt=""
              fill
              aria-hidden="true"
              className="object-cover"
              style={{ objectPosition: 'left center', filter: 'sepia(0.65) saturate(0.65) hue-rotate(-25deg) brightness(0.95)' }}
              quality={90}
              sizes="100vw"
            />
          </div>
          {/* Same flat spotlight dim as the stage below, at the same
              opacity/timing - otherwise the blurred edge and the sharp
              photo would dim at different rates and the seam between them
              would become visible every time an object is hovered. */}
          <div
            className="pointer-events-none absolute inset-0 transition-opacity duration-300"
            style={{ backgroundColor: 'rgba(8,6,4,0.25)', opacity: hoveredObjectId ? 1 : 0 }}
          />
        </div>
        <div className="absolute right-0 top-0 h-full overflow-hidden" style={{ width: '55%', filter: 'blur(50px)' }}>
          <div className="relative h-full w-full" style={{ transform: 'scaleX(24)', transformOrigin: 'right center' }}>
            <Image
              src={desk1}
              alt=""
              fill
              aria-hidden="true"
              className="object-cover"
              style={{ objectPosition: 'right center', filter: 'sepia(0.65) saturate(0.65) hue-rotate(-25deg) brightness(0.95)' }}
              quality={90}
              sizes="100vw"
            />
          </div>
          <div
            className="pointer-events-none absolute inset-0 transition-opacity duration-300"
            style={{ backgroundColor: 'rgba(8,6,4,0.25)', opacity: hoveredObjectId ? 1 : 0 }}
          />
        </div>

        {/* The stage - sized to the photo's own unmodified 1536x1024 ratio
            via height:100% + aspect-ratio (width auto-derives). Every
            object/overlay below is positioned in % of this stage, so they
            land exactly where they always have on the original photo. */}
        <div
          className="absolute left-1/2 top-1/2 h-full -translate-x-1/2 -translate-y-1/2"
          style={{ aspectRatio: DESK_IMG_RATIO }}
        >
          {/* Only the photo itself is edge-faded - a soft gradient over its
              own last ~5% revealing the blurred extension behind it.
              Objects/laptop are siblings below, unmasked, so they're never
              faded regardless of how close to the edge they sit. */}
          <div
            className="absolute inset-0"
            style={{
              maskImage: EDGE_FADE_MASK,
              WebkitMaskImage: EDGE_FADE_MASK,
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
            data-laptop-anchor
            className="absolute z-20"
            style={{ top: '17.6%', left: '33%', width: '31.8%', height: '27.2%' }}
          >
            <LaptopScreen onPhaseChange={setLaptopPhase} forcedPhase={hoveredObject?.phase ?? null} paused={paused} sleepOpacity={screenSleepOpacity} />
          </div>

          {/* Light spill from the screen - falls FORWARD only, onto the
              keyboard and the desk in front of the laptop, starting right
              at the lid's own bottom edge (44.8%) - never behind/around the
              lid itself, which would read as the lid glowing rather than
              the screen lighting what's in front of it. mix-blend-mode
              screen so it genuinely brightens the (desaturated) photo
              underneath instead of just painting a flat tint over it.
              Wrapped in `ambientFade` (opacity only, compounds on top of
              each layer's own phase-based opacity below) so this warm
              ambient/keyboard light fades out as part of "lights off",
              without touching either layer's own existing animation. */}
          <motion.div style={{ opacity: ambientFade }}>
            <div
              className="absolute pointer-events-none motion-safe:transition-opacity"
              style={{
                top: '40%',
                left: '29%',
                width: '38%',
                height: '26%',
                transitionDuration: '700ms',
                opacity: laptopPhase === 'boot' ? 0.4 : 0.75,
                background: 'radial-gradient(ellipse 60% 55% at center, rgba(245,200,140,0.32) 0%, rgba(232,168,85,0.14) 55%, transparent 100%)',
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
                opacity: laptopPhase === 'boot' ? 0.3 : 0.6,
                background: 'radial-gradient(ellipse 60% 65% at center, rgba(232,168,85,0.16) 0%, rgba(232,168,85,0.06) 55%, transparent 100%)',
                mixBlendMode: 'screen',
                filter: 'blur(22px)',
              }}
            />
          </motion.div>

          {/* Spotlight dim - darkens the background PHOTO only (the desk
              surface and the laptop's own physical body are both baked into
              those same pixels). No blur here on purpose: the laptop's body
              is part of this photo too, and blurring it would detach the
              laptop's (separately-rendered, always-sharp) screen content
              from its now-fuzzy body. A fixed mask hole keeps the laptop's
              whole silhouette - body and screen together - fully lit no
              matter which object is hovered. The 5 desk objects are never
              touched by this layer at all (they sit above it, z-[11]); each
              dims/blurs itself individually below.
              Nested inside the SAME edge-fade mask as the photo itself (one
              more mask layer on top of its own laptop-hole one) so the dim
              fades out in the same zone the photo does - without this, the
              dim stays full-strength right up to the stage's hard edge while
              the extension's own flat dim is already showing through there,
              and the mismatch reads as a hard seam the instant anything is
              hovered. */}
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              zIndex: 10,
              maskImage: EDGE_FADE_MASK,
              WebkitMaskImage: EDGE_FADE_MASK,
              maskSize: '100% 100%',
              WebkitMaskSize: '100% 100%',
              maskRepeat: 'no-repeat',
              WebkitMaskRepeat: 'no-repeat',
            }}
          >
            <div
              className="absolute inset-0 transition-opacity duration-300"
              style={{
                backgroundColor: 'rgba(8,6,4,0.25)',
                opacity: hoveredObjectId ? 1 : 0,
                maskImage: 'radial-gradient(ellipse 22% 32% at 48.9% 44%, transparent 0%, transparent 55%, black 100%)',
                WebkitMaskImage: 'radial-gradient(ellipse 22% 32% at 48.9% 44%, transparent 0%, transparent 55%, black 100%)',
              }}
            />
          </div>

          {DESK_OBJECTS.map(object => (
            <ObjectFlyOut key={object.id} id={object.id} progress={transitionProgress} reduceMotion={!!shouldReduceMotion}>
              <DeskObjectButton
                object={object}
                onNavigate={onNavigate}
                isDimmed={hoveredObjectId !== null && hoveredObjectId !== object.id}
                onHoverChange={hovering => {
                  setHoveredObjectId(hovering ? object.id : null);
                  if (hovering) dismissDiscovery();
                }}
                parallax={parallax}
                spread={spread}
                discoveryActive={discoveryHighlightId === object.id}
                paused={paused}
              />
            </ObjectFlyOut>
          ))}

          {/* Light trace - a brief amber pulse from the hovered object to
              the laptop while it swipes to that object's screen. Pure
              decoration (pointer-events-none, SVG coordinates match the
              stage's own actual pixel size via spread.stageWidth, so the
              line's angle is never skewed by viewBox scaling). */}
          <AnimatePresence>
            {hoveredObject && !shouldReduceMotion && spread.stageWidth > 0 && (
              <TraceLine key={hoveredObject.id} object={hoveredObject} stageWidth={spread.stageWidth} spreadT={spread.t} />
            )}
          </AnimatePresence>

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

        {/* Vignette over the WHOLE hero (photo, extensions and everything
            else together) - not per-layer - so the sharp photo and the
            blurred extension read as one single image instead of two
            different textures sitting side by side. Grain is a single
            shared layer (fixed, page-wide) rendered once in RealtimeDive
            instead of being duplicated per-section. */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{ zIndex: 15, background: 'radial-gradient(ellipse 90% 85% at center, transparent 55%, rgba(10,8,6,0.22) 100%)' }}
        />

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

        {/* Discovery hint pill - above the Scroll cue, never both at once
            visually competing since this one only shows pre-first-hover and
            fades for good right after. Also hidden for good past 5% scroll
            progress (the desk dimming/clearing out from under it), and only
            resurfaces back at the top if the visitor still hasn't hovered
            anything yet (discoveryPillVisible stays false for good once
            dismissDiscovery has actually fired). */}
        <AnimatePresence>
          {discoveryPillVisible && !transitionStarted && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.4, ease: EASE_DESK }}
              className="pointer-events-none absolute inset-x-0 bottom-16 z-20 flex justify-center"
            >
              <div
                className="flex items-center gap-2 rounded-full px-4 py-2 text-[13px] font-medium"
                style={{
                  color: '#f3ead9',
                  background: 'rgba(10,8,6,0.55)',
                  border: '1px solid rgba(243,234,217,0.18)',
                  backdropFilter: 'blur(6px)',
                }}
              >
                <Mouse className="h-3.5 w-3.5" />
                Hover the objects to explore
              </div>
            </motion.div>
          )}
        </AnimatePresence>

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
          <LaptopScreen
            onPhaseChange={setLaptopPhase}
            forcedPhase={DESK_OBJECTS.find(o => o.id === expandedMobileId)?.phase ?? null}
            paused={paused}
          />
        </div>

        {/* Discovery hint pill - mobile equivalent of the desktop one above
            the Scroll cue: same fade/dismiss behavior, "tap" instead of
            "hover" since there's no mouse here. */}
        <AnimatePresence>
          {discoveryPillVisible && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.4, ease: EASE_DESK }}
              className="pointer-events-none mt-5 flex justify-center"
            >
              <div
                className="flex items-center gap-2 rounded-full px-4 py-2 text-[13px] font-medium"
                style={{
                  color: '#f3ead9',
                  background: 'rgba(10,8,6,0.55)',
                  border: '1px solid rgba(243,234,217,0.18)',
                  backdropFilter: 'blur(6px)',
                }}
              >
                <Mouse className="h-3.5 w-3.5" />
                Tap an object to explore
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="mt-8 grid grid-cols-1 gap-3">
          {DESK_OBJECTS.map((object, index) => (
            <DeskObjectCard
              key={object.id}
              object={object}
              onNavigate={onNavigate}
              index={index}
              expanded={expandedMobileId === object.id}
              onToggle={() => {
                setExpandedMobileId(prev => (prev === object.id ? null : object.id));
                dismissDiscovery();
              }}
            />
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
