'use client';

import { cloneElement, isValidElement, useEffect, useRef, useState } from 'react';
import { motion, useScroll, useTransform, useSpring, useMotionValueEvent, useReducedMotion } from 'framer-motion';
import { MousePointer2, MessageSquare } from 'lucide-react';
import { THEME } from '@/components/herolaptop/theme';

const EASE = [0.22, 1, 0.36, 1] as const;
const LOOP_SECONDS = 5;

// Page 1 (and everything below it) is dark now - this is its own palette,
// separate from THEME below. THEME stays light and is used ONLY by the app
// windows (BrowserWindow/MiniCard/BoardColumns) - they read as real screens
// glowing in a dark room, not as part of the dark page around them.
const PAGE1 = {
  bg: '#0f0d0b',
  surface: '#17140f',
  line: '#2a251f',
  ink: '#efe6d6',
  muted: '#a89a86',
  amber: '#d9a55b',
  amberSoft: 'rgba(217,165,91,0.14)',
};

// ============================================================================
// Section 01 content - fully time-based (not scroll-scrubbed) once active.
// Rendered exactly once (as Section01Real, in normal document flow) - the
// scroll-linked transition above it is a separate overlay, never a second
// copy of this content.
// ============================================================================

const PRIORITY_PASTEL_BG: Record<string, string> = { high: THEME.pastel.peach, medium: THEME.pastel.yellow, low: THEME.pastel.mint };
const PRIORITY_PASTEL_INK: Record<string, string> = { high: THEME.pastelInk.peach, medium: THEME.pastelInk.yellow, low: THEME.pastelInk.mint };
const LABEL_PASTEL: Record<string, { bg: string; ink: string }> = {
  frontend: { bg: THEME.pastel.lavender, ink: THEME.pastelInk.lavender },
  backend: { bg: THEME.pastel.mint, ink: THEME.pastelInk.mint },
  design: { bg: THEME.pastel.peach, ink: THEME.pastelInk.peach },
};

function Avatar({ initials, size = 22 }: { initials: string; size?: number }) {
  return (
    <span
      className="flex flex-shrink-0 items-center justify-center rounded-full font-bold text-white"
      style={{ width: size, height: size, fontSize: size * 0.4, background: THEME.amber }}
    >
      {initials}
    </span>
  );
}

interface CardData {
  id: string;
  title: string;
  priority: 'high' | 'medium' | 'low';
  label: 'frontend' | 'backend' | 'design';
  assignee: string;
  due: string;
  comments: number;
}

const MAYA_BOARD: Record<string, CardData[]> = {
  'To Do': [
    { id: 'c1', title: 'Design onboarding flow', priority: 'medium', label: 'design', assignee: 'AM', due: 'Oct 12', comments: 2 },
  ],
  'In Progress': [
    { id: 'c2', title: 'Refactor auth middleware', priority: 'medium', label: 'backend', assignee: 'JD', due: 'Oct 11', comments: 1 },
  ],
  Done: [
    { id: 'c3', title: 'Ship v1.2', priority: 'low', label: 'frontend', assignee: 'AM', due: 'Oct 8', comments: 4 },
  ],
};

const DRAGGED_CARD: CardData = { id: 'drag', title: 'Fix mobile nav overflow', priority: 'high', label: 'frontend', assignee: 'SK', due: 'Oct 9', comments: 3 };

// `cardVariants` only matters while a card is participating in the power-on
// stagger (its parent has `initial="hidden" animate="visible"` with
// staggerChildren) - everywhere else (no variants context above it) a plain
// motion.div with no explicit initial/animate just renders at rest, so this
// is free to apply unconditionally.
const cardVariants = {
  hidden: { opacity: 0, y: -14, scale: 0.96 },
  visible: { opacity: 1, y: 0, scale: 1, transition: { type: 'spring' as const, stiffness: 420, damping: 28 } },
};

function MiniCard({ card, style }: { card: CardData; style?: React.CSSProperties }) {
  const label = LABEL_PASTEL[card.label];
  return (
    <motion.div
      variants={cardVariants}
      className="rounded-[8px] p-2.5"
      style={{ background: THEME.surface, border: `1px solid ${THEME.line}`, boxShadow: '0 1px 3px rgba(26,26,26,0.05)', ...style }}
    >
      <div className="text-[12px] font-semibold leading-snug" style={{ color: THEME.ink }}>{card.title}</div>
      <div className="mt-1.5 flex items-center gap-1">
        <span className="rounded-full px-1.5 py-0.5 text-[9px] font-bold capitalize" style={{ background: PRIORITY_PASTEL_BG[card.priority], color: PRIORITY_PASTEL_INK[card.priority] }}>
          {card.priority}
        </span>
        <span className="rounded-full px-1.5 py-0.5 text-[9px] font-semibold capitalize" style={{ background: label.bg, color: label.ink }}>
          {card.label}
        </span>
      </div>
      <div className="mt-1.5 flex items-center justify-between">
        <span className="text-[10px]" style={{ color: THEME.muted }}>{card.due}</span>
        <div className="flex items-center gap-2">
          <span className="flex items-center gap-0.5 text-[10px]" style={{ color: THEME.muted }}>
            <MessageSquare size={10} />
            {card.comments}
          </span>
          <Avatar initials={card.assignee} size={16} />
        </div>
      </div>
    </motion.div>
  );
}

const COLUMN_META: { name: string; dot: string }[] = [
  { name: 'To Do', dot: THEME.pastel.lavender },
  { name: 'In Progress', dot: THEME.pastel.yellow },
  { name: 'Done', dot: THEME.pastel.mint },
];

// Flash + content-fade on power-on ("turning on like a monitor") - only
// animated when `powerOn` is explicitly a boolean (the dive's orchestrated
// entrance); left undefined everywhere else (mobile, reduced motion,
// already-settled state) so those paths render at rest with zero extra cost.
function BrowserWindow({
  name,
  initials,
  children,
  powerOn,
}: {
  name: string;
  initials: string;
  children: React.ReactNode;
  powerOn?: boolean;
}) {
  return (
    // Light theme, deliberately - this reads as a real screen glowing in a
    // dark room, not part of the dark page around it. The glow is a static
    // box-shadow (not animated), so it costs nothing per frame.
    <div
      className="relative overflow-hidden rounded-xl"
      style={{
        background: THEME.bg,
        border: `1px solid ${PAGE1.amber}40`,
        boxShadow: '0 20px 50px rgba(0,0,0,0.45), 0 0 60px rgba(217,165,91,0.18)',
      }}
    >
      <div className="flex items-center gap-2 px-3 py-2" style={{ background: THEME.surfaceAlt, borderBottom: `1px solid ${THEME.line}` }}>
        <span className="h-2.5 w-2.5 rounded-full" style={{ background: '#ff5f57' }} />
        <span className="h-2.5 w-2.5 rounded-full" style={{ background: '#febc2e' }} />
        <span className="h-2.5 w-2.5 rounded-full" style={{ background: '#28c840' }} />
        <div className="ml-2 flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1" style={{ background: THEME.surface, border: `1px solid ${THEME.line}` }}>
          <Avatar initials={initials} size={14} />
          <span className="text-[11px] font-medium" style={{ color: THEME.muted }}>{name}&apos;s board</span>
        </div>
      </div>
      <div className="relative p-3" style={{ fontFamily: 'Inter, system-ui, sans-serif' }}>
        <motion.div
          initial={powerOn === undefined ? false : { opacity: 0 }}
          animate={{ opacity: powerOn === false ? 0 : 1 }}
          transition={{ duration: 0.3, delay: powerOn ? 0.15 : 0 }}
        >
          {children}
        </motion.div>
        {powerOn !== undefined && (
          <motion.div
            className="pointer-events-none absolute inset-0"
            style={{ background: '#fff' }}
            initial={{ opacity: 0 }}
            animate={powerOn ? { opacity: [0, 0.85, 0] } : { opacity: 0 }}
            transition={powerOn ? { duration: 0.2, times: [0, 0.2, 1] } : { duration: 0.15 }}
          />
        )}
      </div>
    </div>
  );
}

function BoardColumns({
  board,
  extra,
}: {
  board: Record<string, CardData[]>;
  /* Animated card rendered as a normal flow item appended to a specific
     column's own card list (not a separately absolutely-positioned overlay
     with guessed coordinates) - guarantees it always sits exactly where a
     real card in that column would, at any viewport width. */
  extra?: Partial<Record<string, React.ReactNode>>;
}) {
  return (
    <div className="grid grid-cols-3 gap-2.5">
      {COLUMN_META.map(col => (
        <div key={col.name} className="flex flex-col gap-1.5 rounded-lg p-2" style={{ background: THEME.surfaceAlt, border: `1px solid ${THEME.line}` }}>
          <div className="flex items-center gap-1.5 px-1 text-[10px] font-semibold" style={{ color: THEME.muted }}>
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: col.dot }} />
            {col.name}
          </div>
          <div className="flex flex-col gap-1.5">
            {board[col.name]?.map(card => <MiniCard key={card.id} card={card} />)}
            {extra?.[col.name]}
          </div>
        </div>
      ))}
    </div>
  );
}

// ---- Live activity feed (right of the headline) ----

const ACTIVITY_ENTRIES = [
  "Maya moved ‘Ship v1.2’ to Done",
  'Jordan is typing…',
  '3 people online',
];

const fadeUpVariants = {
  hidden: { opacity: 0, y: 12 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.4, ease: EASE } },
};

function LiveActivityCard({ active }: { active: boolean }) {
  const [visibleCount, setVisibleCount] = useState(active ? ACTIVITY_ENTRIES.length : 1);

  useEffect(() => {
    if (!active) { setVisibleCount(1); return; }
    setVisibleCount(1);
    const timers = ACTIVITY_ENTRIES.map((_, i) => setTimeout(() => setVisibleCount(i + 2), 700 + i * 900));
    return () => timers.forEach(clearTimeout);
  }, [active]);

  return (
    <motion.div variants={fadeUpVariants} className="w-full max-w-[280px] rounded-xl p-4" style={{ background: PAGE1.surface, border: `1px solid ${PAGE1.line}` }}>
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: PAGE1.muted }}>Live activity</span>
        <span className="flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold" style={{ background: PAGE1.amberSoft, color: PAGE1.amber }}>
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: PAGE1.amber }} />
          Live
        </span>
      </div>
      <div className="mt-3 flex flex-col gap-2">
        {ACTIVITY_ENTRIES.slice(0, visibleCount).map((text, i) => (
          <motion.div
            key={text}
            initial={active ? { opacity: 0, y: 6 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: EASE }}
            className="text-[12px]"
            style={{ color: i === visibleCount - 1 ? PAGE1.ink : PAGE1.muted }}
          >
            {text}
          </motion.div>
        ))}
      </div>
      <div className="mt-3 flex items-center -space-x-1.5 border-t pt-3" style={{ borderColor: PAGE1.line }}>
        {['M', 'J', 'S'].map(i => <Avatar key={i} initials={i} size={20} />)}
        <span className="pl-2.5 text-[11px]" style={{ color: PAGE1.muted }}>3 people online</span>
      </div>
    </motion.div>
  );
}

// ---- Ambient cursor + drag/sync choreography (time-based loop) ----

// Appears last in the power-on sequence (via variants, when nested under a
// staggering parent) - everywhere else (no variants context) it just
// renders at rest, so normal Section01Real usage is unaffected.
const cursorVariants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { duration: 0.3, ease: EASE } },
};

function AmbientCursor({ name, color, path, offset = 0 }: { name: string; color: string; path: { x: number; y: number }[]; offset?: number }) {
  // Two layers: the outer one owns entrance opacity (inherited from the
  // power-on variants context above), the inner one owns the position
  // loop (its own explicit `animate` target, which would otherwise block
  // variant inheritance on the same node).
  return (
    <motion.div variants={cursorVariants} className="pointer-events-none absolute left-8 top-16 z-20">
      <motion.div
        className="flex items-center gap-1"
        animate={{ x: path.map(p => p.x), y: path.map(p => p.y) }}
        transition={{ duration: LOOP_SECONDS, repeat: Infinity, ease: 'easeInOut', delay: offset }}
      >
        <MousePointer2 size={14} color={color} fill={color} />
        <span className="whitespace-nowrap rounded-full px-1.5 py-0.5 text-[9px] font-bold text-white" style={{ background: color }}>{name}</span>
      </motion.div>
    </motion.div>
  );
}

// A single SVG stroke animation carries the "synced" light across the seam -
// one element instead of a handful of separately-animated particles. Uses a
// 0-100 viewBox so the path's own coordinates behave like percentages
// without needing % units in `d`, which SVG path data doesn't support.
function SyncStream({ active }: { active: boolean }) {
  return (
    <svg
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
      style={{ zIndex: 15 }}
    >
      <defs>
        <linearGradient id="syncStreamGrad" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor={THEME.amber} stopOpacity="0" />
          <stop offset="50%" stopColor={THEME.amber} stopOpacity="1" />
          <stop offset="100%" stopColor={THEME.amber} stopOpacity="0" />
        </linearGradient>
      </defs>
      <motion.path
        d="M 46 54 Q 50 46 54 54"
        fill="none"
        stroke="url(#syncStreamGrad)"
        strokeWidth={0.6}
        strokeLinecap="round"
        strokeDasharray="8 80"
        vectorEffect="non-scaling-stroke"
        animate={active ? { strokeDashoffset: [8, -88], opacity: [0, 1, 1, 0] } : { opacity: 0 }}
        transition={active ? { duration: LOOP_SECONDS, repeat: Infinity, ease: 'linear', times: [0, 0.54, 0.6, 0.66] } : { duration: 0.3 }}
      />
    </svg>
  );
}

// Each headline word animates in independently (opacity + y + letter-spacing
// tightening) - `display:block` on the first forces the two-line layout
// (the following inline-block words start a fresh line after a block
// sibling), so all three words stay direct children of one staggering
// container instead of being split across separate line-wrapper elements
// (which would only stagger the lines, not the words).
// Opacity + y + scale only - letter-spacing isn't GPU-compositable
// (animating it forces a layout pass on every frame, which is exactly what
// the performance rules for this transition rule out), so the "tightening"
// read comes from a tiny scaleX settle instead.
const wordVariants = {
  hidden: { opacity: 0, y: 16, scaleX: 1.08 },
  visible: { opacity: 1, y: 0, scaleX: 1, transition: { duration: 0.45, ease: EASE } },
};

function Word({ children, color, display = 'inline-block' }: { children: string; color: string; display?: 'block' | 'inline-block' }) {
  return (
    <motion.span variants={wordVariants} style={{ display, color }}>
      {children}
    </motion.span>
  );
}

const staggerContainer = (staggerChildren: number, delayChildren = 0) => ({
  hidden: {},
  visible: { transition: { staggerChildren, delayChildren } },
});

const headlineVariants = staggerContainer(0.06);
const restVariants = staggerContainer(0.1, 0.25);

function Section01Content({ active, powerOn }: { active: boolean; powerOn?: boolean }) {
  // Column pitch (In Progress -> Done) measured live from the real grid,
  // not a hardcoded px guess - the grid is percentage-based, so the pitch
  // changes with viewport width and a fixed number drifts off target.
  const mayaBoardRef = useRef<HTMLDivElement>(null);
  const [travelX, setTravelX] = useState(150);

  useEffect(() => {
    const measure = () => {
      const cols = mayaBoardRef.current?.querySelectorAll(':scope .grid > div');
      if (!cols || cols.length < 3) return;
      const inProgress = cols[1].getBoundingClientRect();
      const done = cols[2].getBoundingClientRect();
      setTravelX(done.left - inProgress.left);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  // Maya's card: sits in "In Progress" at rest, drags down into "Done"
  // across the loop, then resets for the next cycle.
  // The card must return home before the loop repeats. Returning while still
  // invisible (0.90->0.94) keeps that reset masked the same way the initial
  // drag-to-Done is masked - otherwise it reads as the card un-dragging itself.
  const dragX = active ? [0, 0, travelX, travelX, travelX, 0, 0] : 0;
  const dragY = active ? [0, 0, 54, 54, 54, 0, 0] : 0;
  const dragOpacity = active ? [1, 1, 1, 0, 0, 0, 1] : 1;
  const dragScale = active ? [1, 1.04, 1.02, 0.9, 0.9, 0.9, 1] : 1;
  const dragTimes = [0, 0.2, 0.42, 0.48, 0.90, 0.94, 1];
  // A single shared `ease` warps overall progress before sampling the
  // keyframe table, which desyncs x/y from opacity across segments. An
  // array (one ease per segment) keeps each segment's interpolation
  // independent so position and opacity move in lockstep within a segment.
  const DRAG_EASE: (typeof EASE | 'linear')[] = [EASE, EASE, EASE, 'linear', EASE, EASE];

  const jordanCardOpacity = active ? [0, 0, 0, 0, 1, 1] : 1;
  const jordanCardScale = active ? [0.85, 0.85, 0.85, 0.85, 1, 1] : 1;
  const jordanTimes = [0, 0.48, 0.5, 0.56, 0.62, 1];

  const flashOpacity = active ? [0, 0, 0, 1, 0, 0] : 0;
  const flashTimes = [0, 0.56, 0.6, 0.66, 0.78, 1];

  return (
    <div className="flex w-full flex-col px-6 py-12 md:px-16 md:py-20" style={{ background: PAGE1.bg }}>
      <div className="flex flex-col items-start justify-between gap-8 md:flex-row md:items-center">
        <motion.h2
          variants={headlineVariants}
          className="font-heading text-[2.4rem] font-extrabold leading-[1.1] tracking-tight md:text-[3.6rem]"
        >
          <Word display="block" color={PAGE1.ink}>Real-time.</Word>
          <Word color={PAGE1.amber}>No</Word>{' '}
          <Word color={PAGE1.amber}>refresh.</Word>
        </motion.h2>
        <motion.div variants={restVariants} style={{ display: 'contents' }}>
          <motion.p variants={fadeUpVariants} className="mt-3 max-w-md text-[15px]" style={{ color: PAGE1.muted }}>
            Every change shows up for your whole team instantly.
          </motion.p>
          <LiveActivityCard active={active} />
        </motion.div>
      </div>

      <motion.div variants={restVariants} className="relative mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 md:gap-8">
        <div className="relative" ref={mayaBoardRef}>
          <BrowserWindow name="Maya" initials="M" powerOn={powerOn}>
            <BoardColumns
              board={MAYA_BOARD}
              extra={{
                'In Progress': (
                  <motion.div
                    variants={cardVariants}
                    animate={{ x: dragX, y: dragY, opacity: dragOpacity, scale: dragScale }}
                    transition={{ duration: LOOP_SECONDS, repeat: Infinity, ease: DRAG_EASE, times: dragTimes }}
                  >
                    <MiniCard card={DRAGGED_CARD} style={{ boxShadow: '0 10px 22px rgba(26,26,26,0.16)' }} />
                  </motion.div>
                ),
              }}
            />
          </BrowserWindow>
          <AmbientCursor name="Maya" color={PAGE1.amber} path={[
            { x: 0, y: 0 }, { x: 8, y: -4 }, { x: 40, y: 30 }, { x: 40, y: 30 }, { x: 10, y: 6 }, { x: 0, y: 0 },
          ]} />
        </div>

        <div className="relative">
          <BrowserWindow name="Jordan" initials="J" powerOn={powerOn}>
            <BoardColumns
              board={MAYA_BOARD}
              extra={{
                Done: (
                  <motion.div
                    variants={cardVariants}
                    className="relative"
                    animate={{ opacity: jordanCardOpacity, scale: jordanCardScale }}
                    transition={{ duration: LOOP_SECONDS, repeat: Infinity, ease: EASE, times: jordanTimes }}
                  >
                    <motion.div
                      className="absolute -inset-1 rounded-[10px]"
                      animate={{ opacity: flashOpacity }}
                      transition={{ duration: LOOP_SECONDS, repeat: Infinity, ease: EASE, times: flashTimes }}
                      style={{ background: THEME.amberSoft }}
                    />
                    <MiniCard card={DRAGGED_CARD} />
                  </motion.div>
                ),
              }}
            />
          </BrowserWindow>
          <AmbientCursor name="Jordan" color="#6b8f9e" offset={0.6} path={[
            { x: 0, y: 0 }, { x: -10, y: 8 }, { x: 10, y: -6 }, { x: 0, y: 10 }, { x: -6, y: 0 }, { x: 0, y: 0 },
          ]} />
        </div>

        <SyncStream active={active} />
      </motion.div>

      <motion.div variants={restVariants} className="mt-6 flex justify-center">
        <motion.span
          variants={fadeUpVariants}
          className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-semibold"
          style={{ background: PAGE1.amberSoft, color: PAGE1.amber }}
        >
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: PAGE1.amber }} />
          Synced instantly
        </motion.span>
      </motion.div>
    </div>
  );
}

function Section01Real({ powerOn }: { powerOn?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [intersecting, setIntersecting] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => setIntersecting(entry.isIntersecting), { threshold: 0.3 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // In the dive context, this element's -100vh margin means it geometrically
  // intersects the viewport well before it's actually visible (still behind
  // the pinned overlay) - gating the loop choreography on powerOn too (not
  // just intersection) means the half-dozen concurrently-animating pieces
  // (drag card, cursors, sync stream) don't start running until there's
  // actually something to see, instead of burning frames on hidden content
  // during the most performance-sensitive part of the scroll.
  const active = intersecting && (powerOn === undefined || powerOn === true);

  return (
    <motion.div
      ref={ref}
      id="features"
      initial={powerOn === undefined ? false : 'hidden'}
      animate={powerOn === false ? 'hidden' : 'visible'}
      variants={{ hidden: {}, visible: { transition: { staggerChildren: 0 } } }}
    >
      <Section01Content active={active} powerOn={powerOn} />
    </motion.div>
  );
}

// ============================================================================
// "Lights out, power on" - the hero's own light dims to black (scroll-linked,
// ~0.7 viewport, spring-smoothed, rewinds on scroll up), then a time-based
// sequence plays once: a beat of black, an amber line extends across the
// middle, it splits open (transform only) to reveal section 01 underneath,
// and section 01's own content powers on in stages. Scrolling back up while
// this is playing (or after) reverses it - "power off" - back toward black.
// Only transform/opacity are ever animated; the one piece of React state
// (the power phase) is edge-triggered off the scroll-linked progress, not
// updated per frame.
// ============================================================================

interface Rect { left: number; top: number; width: number; height: number }

function useLaptopScreenRect() {
  const [rect, setRect] = useState<Rect | null>(null);
  const [viewport, setViewport] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const measure = () => {
      const el = document.querySelector('[data-laptop-screen-anchor]');
      if (el) {
        const r = el.getBoundingClientRect();
        setRect({ left: r.left, top: r.top, width: r.width, height: r.height });
      }
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  return { rect, viewport };
}

// Total pinned section height, in viewport units. Pin-scroll-distance is
// (SECTION_VH - 1)V; lights-out consumes the first 0.7V of that, leaving the
// rest as a buffer for the time-based power-on sequence to play during
// (power-on isn't scroll-scrubbed, so it doesn't need the buffer to be
// scroll-distance-exact - it just needs to typically have room to finish
// before the pin releases).
const SECTION_VH = 2.6;
const PIN_DISTANCE_VH = SECTION_VH - 1;
const LIGHTS_OUT_VH = 0.7;
const LIGHTS_OUT_END = LIGHTS_OUT_VH / PIN_DISTANCE_VH;

type PowerPhase = 'off' | 'black' | 'line' | 'split' | 'content';
const POWER_TIMING = { black: 150, line: 350, split: 500 };

// Sparse, slow-drifting amber dust in the black background - a single small
// canvas, not individually-animated DOM nodes. Paused via IntersectionObserver
// when scrolled out of view (and never started at all under reduced motion).
function DustCanvas({ active }: { active: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !active) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let w = canvas.offsetWidth, h = canvas.offsetHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      w = canvas.offsetWidth; h = canvas.offsetHeight;
      canvas.width = w * dpr; canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const particles = Array.from({ length: 30 }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      r: 0.5 + Math.random() * 1,
      vx: (Math.random() - 0.5) * 0.06,
      vy: -0.03 - Math.random() * 0.05,
      a: 0.15 + Math.random() * 0.25,
    }));

    function tick() {
      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);
      for (const p of particles) {
        p.x += p.vx; p.y += p.vy;
        if (p.y < -5) { p.y = h + 5; p.x = Math.random() * w; }
        if (p.x < -5) p.x = w + 5;
        if (p.x > w + 5) p.x = -5;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(217,165,91,${p.a})`;
        ctx.fill();
      }
      rafRef.current = requestAnimationFrame(tick);
    }
    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      window.removeEventListener('resize', resize);
    };
  }, [active]);

  return <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full" style={{ zIndex: 19 }} />;
}

function DesktopDive({ childElement, onPowerChange }: { childElement: React.ReactElement; onPowerChange: (on: boolean) => void }) {
  const sectionRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: sectionRef, offset: ['start start', 'end end'] });
  // Soft spring so the whole transition glides rather than tracking the raw
  // wheel delta 1:1 - a gentle stiffness/damping pair reads as "floaty", not
  // laggy, and rewinds symmetrically on scroll up for free (it's just a
  // function of the current scroll position, no direction-dependent state).
  const p = useSpring(scrollYProgress, { stiffness: 90, damping: 20, mass: 0.5 });

  const { rect, viewport } = useLaptopScreenRect();

  // Lights-out-local progress: 0 at the very top of the pin, 1 once 0.7
  // viewport of scroll has passed (clamped beyond, same as the raw [0,1]
  // mapping below).
  const lightsOutProgress = useTransform(p, [0, LIGHTS_OUT_END], [0, 1]);

  // The hero's own idle float/parallax/laptop-cycle pause flag - edge-
  // triggered the same way as the power phase below: the `change` listener
  // fires every scroll frame (inherent to subscribing to a motion value),
  // but the ref check means the actual setState only runs on real crossings.
  const [transitionActive, setTransitionActive] = useState(false);
  const transitionActiveRef = useRef(false);
  useMotionValueEvent(scrollYProgress, 'change', v => {
    const next = v > 0.001 && v < 0.999;
    if (next !== transitionActiveRef.current) {
      transitionActiveRef.current = next;
      setTransitionActive(next);
    }
  });

  // Power phase state machine - 'off' while lights-out hasn't finished yet,
  // then a one-shot timed sequence once it has. Scrolling back up before (or
  // during) collapses it straight back to 'off', which (via the variants
  // above) animates section 01's content back toward hidden too - "power
  // off". The crossing check is edge-triggered off `lightsOutProgress`
  // reaching exactly 1/0, not per-frame.
  const [powerPhase, setPowerPhase] = useState<PowerPhase>('off');
  const poweredRef = useRef(false);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    // Section 01's content only actually reveals once the structural cover
    // (black -> line -> split) has fully opened - every phase before
    // 'content' must still read as hidden, not just 'off', or the headline
    // starts fading in while the black cover is still closed over it.
    onPowerChange(powerPhase === 'content');
  }, [powerPhase, onPowerChange]);

  useMotionValueEvent(lightsOutProgress, 'change', v => {
    const crossed = v >= 1;
    if (crossed && !poweredRef.current) {
      poweredRef.current = true;
      timersRef.current.forEach(clearTimeout);
      timersRef.current = [];
      setPowerPhase('black');
      timersRef.current.push(setTimeout(() => setPowerPhase('line'), POWER_TIMING.black));
      timersRef.current.push(setTimeout(() => setPowerPhase('split'), POWER_TIMING.black + POWER_TIMING.line));
      timersRef.current.push(setTimeout(() => setPowerPhase('content'), POWER_TIMING.black + POWER_TIMING.line + POWER_TIMING.split));
    } else if (!crossed && poweredRef.current) {
      poweredRef.current = false;
      timersRef.current.forEach(clearTimeout);
      timersRef.current = [];
      setPowerPhase('off');
    }
  });

  useEffect(() => () => timersRef.current.forEach(clearTimeout), []);

  // Snap to the nearer end if the visitor stops scrolling mid-transition -
  // only while actual scroll position is still within this section's own
  // range, so it never fights normal scrolling once past it.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const onScroll = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const raw = scrollYProgress.get();
        const pinHeight = window.innerHeight * PIN_DISTANCE_VH;
        if (window.scrollY > pinHeight + 4) return;
        if (raw > 0.04 && raw < 0.96) {
          const target = raw < 0.5 ? 0 : pinHeight;
          window.scrollTo({ top: target, behavior: 'smooth' });
        }
      }, 160);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); clearTimeout(timer); };
  }, [scrollYProgress]);

  // will-change only while each layer is actually animating, not for the
  // whole transition - each one's own active window, not a blanket value.
  const dimWillChange = useTransform(lightsOutProgress, v => (v > 0.001 && v < 0.999 ? 'opacity' : 'auto'));
  const lineActive = powerPhase === 'line' || powerPhase === 'split' || powerPhase === 'content';
  const splitActive = powerPhase === 'split';

  // Phase 1 (0 -> 0.7V): lights out. The lamp light (everything except the
  // screen) dims first via a masked overlay, then the screen's own glow
  // fades too via a second, unmasked overlay reaching full black. Opacity
  // only; the mask itself is a static property computed once per
  // measurement, not animated frame to frame.
  const lampDim = useTransform(lightsOutProgress, [0, 0.6], [0, 1]);
  const screenDim = useTransform(lightsOutProgress, [0.6, 1], [0, 1]);
  const maskStyle = rect && viewport.w > 0 && viewport.h > 0
    ? (() => {
        const cx = ((rect.left + rect.width / 2) / viewport.w) * 100;
        const cy = ((rect.top + rect.height / 2) / viewport.h) * 100;
        const rx = (rect.width / 2 / viewport.w) * 100 * 1.25;
        const ry = (rect.height / 2 / viewport.h) * 100 * 1.25;
        const mask = `radial-gradient(ellipse ${rx}% ${ry}% at ${cx}% ${cy}%, transparent 0%, transparent 55%, black 100%)`;
        return { maskImage: mask, WebkitMaskImage: mask };
      })()
    : {};

  return (
    <section ref={sectionRef} className="relative" style={{ height: `${SECTION_VH * 100}vh` }}>
      <div className="sticky top-0 h-screen w-full overflow-hidden" style={{ background: PAGE1.bg }}>
        {/* The desk itself - stays completely still, no scaling. Its own
            idle-float/parallax/laptop-cycle animations pause while this
            transition is mid-progress or has fully completed (covered by
            `transitionActive` for the scroll-driven part; once powered on,
            the overlay in front of it means it's no longer visible anyway,
            but pausing stays correct not to burn frames on it). */}
        {cloneElement(childElement, { paused: transitionActive || powerPhase !== 'off' })}

        {/* Lamp dim - masked, exempts the screen's own glow */}
        <motion.div
          className="pointer-events-none absolute inset-0"
          style={{ zIndex: 20, opacity: lampDim, background: '#000', willChange: dimWillChange, ...maskStyle }}
        />
        {/* Screen glow fade - unmasked, completes the blackout */}
        <motion.div
          className="pointer-events-none absolute inset-0"
          style={{ zIndex: 21, opacity: screenDim, background: PAGE1.bg, willChange: dimWillChange }}
        />

        {/* Power-on structural reveal - amber line extends, then splits the
            black cover open (transform only) to reveal section 01, which
            sits directly underneath with zero gap (see the -100vh margin
            where this is rendered). */}
        <div className="pointer-events-none absolute inset-0" style={{ zIndex: 22 }}>
          {/* Only while the black background is actually on screen - once
              content has fully revealed (phase 'content'), the dust isn't
              visually relevant anymore and shouldn't keep drawing. */}
          <DustCanvas active={powerPhase === 'black' || powerPhase === 'line' || powerPhase === 'split'} />
          <motion.div
            className="absolute left-1/2 top-1/2 h-px -translate-y-1/2"
            style={{ width: '60vw', maxWidth: 640, background: PAGE1.amber, boxShadow: `0 0 12px ${PAGE1.amber}`, transformOrigin: '50% 50%' }}
            initial={{ scaleX: 0, x: '-50%', opacity: 0 }}
            animate={lineActive ? { scaleX: splitActive || powerPhase === 'content' ? 0 : 1, x: '-50%', opacity: splitActive || powerPhase === 'content' ? 0 : 1 } : { scaleX: 0, x: '-50%', opacity: 0 }}
            transition={{ duration: splitActive || powerPhase === 'content' ? 0.15 : POWER_TIMING.line / 1000, ease: [0.16, 1, 0.3, 1] }}
          />
          <motion.div
            className="absolute inset-x-0 top-0 h-1/2"
            style={{ background: PAGE1.bg, transformOrigin: 'top' }}
            initial={{ scaleY: 1 }}
            animate={{ scaleY: splitActive || powerPhase === 'content' ? 0 : 1 }}
            transition={{ duration: POWER_TIMING.split / 1000, ease: EASE }}
          />
          <motion.div
            className="absolute inset-x-0 bottom-0 h-1/2"
            style={{ background: PAGE1.bg, transformOrigin: 'bottom' }}
            initial={{ scaleY: 1 }}
            animate={{ scaleY: splitActive || powerPhase === 'content' ? 0 : 1 }}
            transition={{ duration: POWER_TIMING.split / 1000, ease: EASE }}
          />
        </div>
      </div>
    </section>
  );
}

function DesktopExperience({ childElement }: { childElement: React.ReactElement }) {
  const [powerOn, setPowerOn] = useState(false);
  return (
    <>
      <DesktopDive childElement={childElement} onPowerChange={setPowerOn} />
      {/* -100vh pulls this up to start exactly where the pinned section's
          sticky child releases (an N-viewport section with a 1-viewport
          sticky child always leaves a trailing gap equal to the sticky
          child's own height). Without this, scrolling through that gap
          would reveal the hero's own scrolled-away corners before section 01
          arrived. This closes that gap to exactly zero. */}
      <div style={{ marginTop: '-100vh' }}>
        <Section01Real powerOn={powerOn} />
      </div>
    </>
  );
}

// Phones: no pin, no scroll-linked transition - just the hero, then section
// 01 fading up into view as it's scrolled to (a plain IntersectionObserver
// reveal, not tied to scroll position per frame).
function MobilePreview() {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) setVisible(true); }, { threshold: 0.15 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <motion.div
      ref={ref}
      initial={{ opacity: 0, y: 16 }}
      animate={visible ? { opacity: 1, y: 0 } : undefined}
      transition={{ duration: 0.5, ease: EASE }}
    >
      <Section01Real />
    </motion.div>
  );
}

function MobileDive({ childElement }: { childElement: React.ReactElement }) {
  return (
    <>
      {cloneElement(childElement, { paused: false })}
      <MobilePreview />
    </>
  );
}

// Reduced motion: instant cut, no pin, no movement - content just shows
// without animation once scrolled to.
function ReducedMotionFallback({ childElement }: { childElement: React.ReactElement }) {
  return (
    <>
      {cloneElement(childElement, { paused: false })}
      <Section01Real />
    </>
  );
}

export default function RealtimeDive({ children }: { children: React.ReactNode }) {
  const shouldReduceMotion = useReducedMotion();
  const [isDesktop, setIsDesktop] = useState<boolean | null>(null);

  useEffect(() => {
    const mql = window.matchMedia('(min-width: 768px)');
    setIsDesktop(mql.matches);
    const handler = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    mql.addEventListener('change', handler);
    return () => mql.removeEventListener('change', handler);
  }, []);

  if (!isValidElement(children)) return <>{children}</>;

  if (shouldReduceMotion) {
    return <ReducedMotionFallback childElement={children} />;
  }

  if (isDesktop) {
    return <DesktopExperience childElement={children} />;
  }
  return <MobileDive childElement={children} />;
}
