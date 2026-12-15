'use client';

import { isValidElement, useEffect, useRef, useState } from 'react';
import { motion, useScroll, useTransform, useSpring, useReducedMotion, useMotionValueEvent } from 'framer-motion';
import { MousePointer2, MessageSquare } from 'lucide-react';
import { THEME } from '@/components/herolaptop/theme';

const EASE = [0.22, 1, 0.36, 1] as const;
const LOOP_SECONDS = 5;

// Page 1 (and everything below it) is dark - its own palette, separate
// from THEME below. THEME stays light and is used ONLY by the app windows
// (BrowserWindow/MiniCard/BoardColumns) - they read as real screens glowing
// in a dark room, not as part of the dark page around them.
// `bg` is sampled directly from the darkest pixels along the bottom edge of
// the hero's own desk photo (post CSS-filter, since that's the color that
// actually reaches the screen) - see scratchpad/sample_seam.py. It came
// back pure black, which is why the gradient/backdrop below fade to #000.
const PAGE1 = {
  bg: '#000000',
  surface: '#17140f',
  line: '#2a251f',
  ink: '#efe6d6',
  muted: '#a89a86',
  amber: '#d9a55b',
  amberSoft: 'rgba(217,165,91,0.14)',
};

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

// Plain presentation only - entrance motion (the cascade-in) lives on the
// wrapping motion.div in BoardColumns, not here, so this component can also
// be reused undecorated for the always-running drag/sync-loop card copies.
function MiniCard({ card, style }: { card: CardData; style?: React.CSSProperties }) {
  const label = LABEL_PASTEL[card.label];
  return (
    <div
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
    </div>
  );
}

const COLUMN_META: { name: string; dot: string }[] = [
  { name: 'To Do', dot: THEME.pastel.lavender },
  { name: 'In Progress', dot: THEME.pastel.yellow },
  { name: 'Done', dot: THEME.pastel.mint },
];

function BrowserWindow({
  name,
  initials,
  standUp,
  children,
}: {
  name: string;
  initials: string;
  /* undefined (mobile/reduced-motion) -> whole window just fades up as one
     block; set -> the window performs the 3D stand-up spring on its own. */
  standUp?: { delay: number; started: boolean; instant: boolean };
  children: React.ReactNode;
}) {
  const content = (
    <div
      className="overflow-hidden rounded-xl"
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
        {children}
      </div>
    </div>
  );

  if (!standUp) return <>{content}</>;

  const { delay, started, instant } = standUp;
  return (
    <motion.div
      style={{ transformOrigin: 'bottom center' }}
      initial={instant ? false : { rotateX: 70, y: 40, opacity: 0 }}
      animate={instant || started ? { rotateX: 0, y: 0, opacity: 1 } : undefined}
      transition={{ type: 'spring', stiffness: 120, damping: 14, delay }}
    >
      {content}
    </motion.div>
  );
}

function BoardColumns({
  board,
  extra,
  cascade,
  cascadeDelay = 0,
  instant,
}: {
  board: Record<string, CardData[]>;
  extra?: Partial<Record<string, React.ReactNode>>;
  cascade?: boolean;
  cascadeDelay?: number;
  instant?: boolean;
}) {
  let cardIndex = 0;
  return (
    <div className="grid grid-cols-3 gap-2.5">
      {COLUMN_META.map(col => (
        <div key={col.name} className="flex flex-col gap-1.5 rounded-lg p-2" style={{ background: THEME.surfaceAlt, border: `1px solid ${THEME.line}` }}>
          <div className="flex items-center gap-1.5 px-1 text-[10px] font-semibold" style={{ color: THEME.muted }}>
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: col.dot }} />
            {col.name}
          </div>
          <div className="flex flex-col gap-1.5">
            {board[col.name]?.map(card => {
              const delay = cascadeDelay + cardIndex * 0.06;
              cardIndex += 1;
              return (
                <motion.div
                  key={card.id}
                  initial={instant ? false : { y: -16, opacity: 0 }}
                  animate={instant || cascade ? { y: 0, opacity: 1 } : undefined}
                  transition={{ type: 'spring', stiffness: 380, damping: 24, delay }}
                >
                  <MiniCard card={card} />
                </motion.div>
              );
            })}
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

// `typeFirstDelay`, when set, types the first entry character by character
// starting at that delay (the entrance's own choreography) instead of the
// plain staggered-line reveal used everywhere else (mobile, reduced
// motion, or if this card is ever reused outside the entrance).
function LiveActivityCard({ active, typeFirstDelay, slideInDelay, instant }: { active: boolean; typeFirstDelay?: number; slideInDelay?: number; instant?: boolean }) {
  const [visibleCount, setVisibleCount] = useState(active && typeFirstDelay === undefined ? ACTIVITY_ENTRIES.length : 1);
  const [typed, setTyped] = useState(typeFirstDelay === undefined ? ACTIVITY_ENTRIES[0] : '');

  useEffect(() => {
    if (!active) { setVisibleCount(1); setTyped(typeFirstDelay === undefined ? ACTIVITY_ENTRIES[0] : ''); return; }
    const timeouts: ReturnType<typeof setTimeout>[] = [];
    let charInterval: ReturnType<typeof setInterval> | undefined;

    if (typeFirstDelay === undefined) {
      setVisibleCount(1);
      ACTIVITY_ENTRIES.forEach((_, i) => {
        timeouts.push(setTimeout(() => setVisibleCount(i + 2), 700 + i * 900));
      });
    } else {
      setVisibleCount(1);
      setTyped('');
      timeouts.push(setTimeout(() => {
        const full = ACTIVITY_ENTRIES[0];
        let i = 0;
        charInterval = setInterval(() => {
          i += 1;
          setTyped(full.slice(0, i));
          if (i >= full.length) {
            if (charInterval) clearInterval(charInterval);
            ACTIVITY_ENTRIES.slice(1).forEach((_, j) => {
              timeouts.push(setTimeout(() => setVisibleCount(j + 3), 350 + j * 650));
            });
          }
        }, 25);
      }, typeFirstDelay));
    }
    return () => { timeouts.forEach(clearTimeout); if (charInterval) clearInterval(charInterval); };
  }, [active, typeFirstDelay]);

  const card = (
    <div className="w-full max-w-[280px] rounded-xl p-4" style={{ background: PAGE1.surface, border: `1px solid ${PAGE1.line}` }}>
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
            {i === 0 && typeFirstDelay !== undefined ? typed : text}
          </motion.div>
        ))}
      </div>
      <div className="mt-3 flex items-center -space-x-1.5 border-t pt-3" style={{ borderColor: PAGE1.line }}>
        {['M', 'J', 'S'].map(i => <Avatar key={i} initials={i} size={20} />)}
        <span className="pl-2.5 text-[11px]" style={{ color: PAGE1.muted }}>3 people online</span>
      </div>
    </div>
  );

  if (slideInDelay === undefined) return card;
  return (
    <motion.div
      initial={instant ? false : { opacity: 0, x: 20 }}
      animate={instant || active ? { opacity: 1, x: 0 } : undefined}
      transition={{ duration: 0.4, ease: EASE, delay: slideInDelay }}
    >
      {card}
    </motion.div>
  );
}

// ---- Ambient cursor + drag/sync choreography (time-based loop) ----

// `entranceDelay` flies the cursor in from 200px off-screen left along a
// shallow curve (an intermediate keyframe bends the path instead of a
// straight line) once, then the normal repeating ambient path takes over
// from wherever it lands - two nested motion.divs so the one-time entrance
// and the repeat:Infinity loop don't fight over the same `animate` target.
function AmbientCursor({ name, color, path, offset = 0, entranceDelay }: { name: string; color: string; path: { x: number; y: number }[]; offset?: number; entranceDelay?: number }) {
  const flying = entranceDelay !== undefined;
  return (
    <motion.div
      className="pointer-events-none absolute left-8 top-16 z-20"
      initial={flying ? { opacity: 0, x: -200, y: 30 } : undefined}
      animate={flying ? { opacity: [0, 1, 1], x: [-200, -30, 0], y: [30, -8, 0] } : undefined}
      transition={flying ? { duration: 0.7, ease: EASE, delay: entranceDelay, times: [0, 0.6, 1] } : undefined}
    >
      <motion.div
        className="flex items-center gap-1"
        animate={{ x: path.map(p => p.x), y: path.map(p => p.y) }}
        transition={{ duration: LOOP_SECONDS, repeat: Infinity, ease: 'easeInOut', delay: flying ? entranceDelay! + 0.7 + offset : offset }}
      >
        <MousePointer2 size={14} color={color} fill={color} />
        <span className="whitespace-nowrap rounded-full px-1.5 py-0.5 text-[9px] font-bold text-white" style={{ background: color }}>{name}</span>
      </motion.div>
    </motion.div>
  );
}

// A single SVG stroke animation carries the "synced" light across the seam -
// one element instead of a handful of separately-animated particles.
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

// Headline character-condense: each character is its own span, starting
// offset horizontally by its distance from its own word's center (14px per
// character-index unit) with opacity 0, converging to its natural position
// while fading in. All characters of a line share one delay (the line-level
// stagger between "Real-time." and "No refresh." is the only stagger named
// in the spec - there is no additional per-character delay beyond the
// shared convergence).
function HeadlineWord({ text, color, delay, started, instant }: { text: string; color: string; delay: number; started: boolean; instant: boolean }) {
  const chars = text.split('');
  const centerIndex = (chars.length - 1) / 2;
  return (
    <span style={{ display: 'inline-block', color }}>
      {chars.map((ch, i) => {
        const offset = (i - centerIndex) * 14;
        return (
          <motion.span
            key={i}
            style={{ display: 'inline-block', whiteSpace: 'pre' }}
            initial={instant ? false : { x: offset, opacity: 0 }}
            animate={instant || started ? { x: 0, opacity: 1 } : undefined}
            transition={{ duration: 0.55, ease: EASE, delay }}
          >
            {ch}
          </motion.span>
        );
      })}
    </span>
  );
}

interface Entrance {
  started: boolean;
  loopActive: boolean;
  desktop: boolean;
  instant: boolean;
}

function Section01Content({ entrance }: { entrance: Entrance }) {
  const { started, loopActive, desktop, instant } = entrance;
  const active = loopActive;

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

  const dragX = active ? [0, 0, travelX, travelX, travelX, 0, 0] : 0;
  const dragY = active ? [0, 0, 54, 54, 54, 0, 0] : 0;
  const dragOpacity = active ? [1, 1, 1, 0, 0, 0, 1] : 1;
  const dragScale = active ? [1, 1.04, 1.02, 0.9, 0.9, 0.9, 1] : 1;
  const dragTimes = [0, 0.2, 0.42, 0.48, 0.90, 0.94, 1];
  const DRAG_EASE: (typeof EASE | 'linear')[] = [EASE, EASE, EASE, 'linear', EASE, EASE];

  const jordanCardOpacity = active ? [0, 0, 0, 0, 1, 1] : 1;
  const jordanCardScale = active ? [0.85, 0.85, 0.85, 0.85, 1, 1] : 1;
  const jordanTimes = [0, 0.48, 0.5, 0.56, 0.62, 1];

  const flashOpacity = active ? [0, 0, 0, 1, 0, 0] : 0;
  const flashTimes = [0, 0.56, 0.6, 0.66, 0.78, 1];

  const subDelay = instant ? 0 : 0.7;
  const pillDelay = instant ? 0 : (desktop ? 2.5 : 1.0);

  // Mobile/reduced-motion fallback: windows (+ their cursor) just fade up
  // as one block, no 3D stand-up, no card cascade, no cursor fly-in curve.
  const windowFadeUp = (delay: number) => (instant
    ? undefined
    : { initial: { opacity: 0, y: 16 }, animate: started ? { opacity: 1, y: 0 } : undefined, transition: { duration: 0.45, ease: EASE, delay } });

  return (
    <div className="relative flex w-full flex-col px-6 py-12 md:px-16 md:py-20" style={{ background: PAGE1.bg, zIndex: 33 }}>
      <div className="flex flex-col items-start justify-between gap-8 md:flex-row md:items-center">
        <div>
          <h2 data-headline-anchor className="font-heading text-[2.4rem] font-extrabold leading-[1.1] tracking-tight md:text-[3.6rem]">
            <span style={{ display: 'block' }}>
              <HeadlineWord text="Real-time." color={PAGE1.ink} delay={0} started={started} instant={instant} />
            </span>
            <span style={{ display: 'block' }}>
              <HeadlineWord text="No" color={PAGE1.amber} delay={0.15} started={started} instant={instant} />
              {' '}
              <HeadlineWord text="refresh." color={PAGE1.amber} delay={0.15} started={started} instant={instant} />
            </span>
          </h2>
          <motion.p
            className="mt-3 max-w-md text-[15px]"
            style={{ color: PAGE1.muted }}
            initial={instant ? false : { opacity: 0 }}
            animate={instant || started ? { opacity: 1 } : undefined}
            transition={{ duration: 0.3, ease: EASE, delay: subDelay }}
          >
            Every change shows up for your whole team instantly.
          </motion.p>
        </div>
        <LiveActivityCard
          active={active}
          typeFirstDelay={desktop && !instant ? 1.9 * 1000 : undefined}
          slideInDelay={desktop && !instant ? 1.85 : undefined}
          instant={instant}
        />
      </div>

      <div className="relative mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 md:gap-8" style={{ perspective: desktop ? 1200 : undefined }}>
        <motion.div className="relative" ref={mayaBoardRef} {...(desktop ? {} : windowFadeUp(0.2))}>
          <BrowserWindow name="Maya" initials="M" standUp={desktop ? { delay: 0.5, started, instant } : undefined}>
            <BoardColumns
              board={MAYA_BOARD}
              cascade={desktop ? started : true}
              cascadeDelay={1.2}
              instant={!desktop || instant}
              extra={{
                'In Progress': (
                  <motion.div
                    animate={{ x: dragX, y: dragY, opacity: dragOpacity, scale: dragScale }}
                    transition={{ duration: LOOP_SECONDS, repeat: Infinity, ease: DRAG_EASE, times: dragTimes }}
                  >
                    <MiniCard card={DRAGGED_CARD} style={{ boxShadow: '0 10px 22px rgba(26,26,26,0.16)' }} />
                  </motion.div>
                ),
              }}
            />
          </BrowserWindow>
          <AmbientCursor name="Maya" color={PAGE1.amber} entranceDelay={desktop && !instant ? 1.8 : undefined} path={[
            { x: 0, y: 0 }, { x: 8, y: -4 }, { x: 40, y: 30 }, { x: 40, y: 30 }, { x: 10, y: 6 }, { x: 0, y: 0 },
          ]} />
        </motion.div>

        <motion.div className="relative" {...(desktop ? {} : windowFadeUp(0.35))}>
          <BrowserWindow name="Jordan" initials="J" standUp={desktop ? { delay: 0.65, started, instant } : undefined}>
            <BoardColumns
              board={MAYA_BOARD}
              cascade={desktop ? started : true}
              cascadeDelay={1.35}
              instant={!desktop || instant}
              extra={{
                Done: (
                  <motion.div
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
          <AmbientCursor name="Jordan" color="#6b8f9e" offset={0.6} entranceDelay={desktop && !instant ? 2.0 : undefined} path={[
            { x: 0, y: 0 }, { x: -10, y: 8 }, { x: 10, y: -6 }, { x: 0, y: 10 }, { x: -6, y: 0 }, { x: 0, y: 0 },
          ]} />
        </motion.div>

        <SyncStream active={active} />
      </div>

      <div className="mt-6 flex justify-center">
        <motion.span
          className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-semibold"
          style={{ background: PAGE1.amberSoft, color: PAGE1.amber }}
          initial={instant ? false : { opacity: 0 }}
          animate={instant || started ? { opacity: 1 } : undefined}
          transition={{ duration: 0.4, ease: EASE, delay: pillDelay }}
        >
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: PAGE1.amber }} />
          Synced instantly
        </motion.span>
      </div>
    </div>
  );
}

// Scroll position (document Y) at which the headline's top edge reaches
// 40% of the viewport height - the single shared trigger point for both
// the glow's landing and the page-1 entrance. Computed fresh each call
// (cheap: one getBoundingClientRect), not cached, so resizes/zoom never
// go stale.
function headlineTriggerScrollY(headline: HTMLElement): number {
  const rect = headline.getBoundingClientRect();
  const vh = window.innerHeight;
  const docTop = rect.top + window.scrollY;
  return docTop - 0.4 * vh;
}

// Plays once, when the page-1 headline reaches 40% of the viewport height
// (the same moment the glow lands, below) - ref-guarded so it never replays
// on scroll back up. Reduced motion (or the observer never firing, e.g. a
// tool that skips scroll events) shows the final state instantly - all
// content is already in the DOM either way, nothing mounts mid-animation.
function Section01Real() {
  const ref = useRef<HTMLDivElement>(null);
  const shouldReduceMotion = useReducedMotion();
  const [started, setStarted] = useState(false);
  const [loopActive, setLoopActive] = useState(false);
  const [desktop, setDesktop] = useState(true);
  const firedRef = useRef(false);
  const { scrollY } = useScroll();
  const loopTimerRef = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    const mql = window.matchMedia('(min-width: 768px)');
    setDesktop(mql.matches);
    const handler = (e: MediaQueryListEvent) => setDesktop(e.matches);
    mql.addEventListener('change', handler);
    return () => mql.removeEventListener('change', handler);
  }, []);

  useEffect(() => {
    if (!shouldReduceMotion) return;
    setStarted(true);
    setLoopActive(true);
  }, [shouldReduceMotion]);

  const fire = () => {
    if (firedRef.current) return;
    firedRef.current = true;
    setStarted(true);
    const w = window as unknown as { __entranceLog?: { phase: string; t: number }[] };
    w.__entranceLog = w.__entranceLog || [];
    w.__entranceLog.push({ phase: 'started', t: performance.now() });
    loopTimerRef.current = setTimeout(() => {
      setLoopActive(true);
      w.__entranceLog!.push({ phase: 'loopActive', t: performance.now() });
    }, 2500);
  };

  useMotionValueEvent(scrollY, 'change', (latest) => {
    if (shouldReduceMotion || firedRef.current) return;
    const headline = ref.current?.querySelector('[data-headline-anchor]') as HTMLElement | null;
    if (!headline) return;
    if (latest >= headlineTriggerScrollY(headline)) fire();
  });

  useEffect(() => () => { if (loopTimerRef.current) clearTimeout(loopTimerRef.current); }, []);

  const entrance: Entrance = { started, loopActive, desktop, instant: !!shouldReduceMotion };

  return (
    <div ref={ref} id="features">
      <Section01Content entrance={entrance} />
    </div>
  );
}

// ============================================================================
// Natural "lights out" - no pinning, no sticky container. The page scrolls
// normally; a black overlay on the hero fades in as it scrolls up and out
// of view (opacity only, driven by the hero's own scroll progress). The
// hero's own idle-float/parallax/laptop-cycle animations pause themselves
// once out of view (see deskscene.tsx's own IntersectionObserver) - nothing
// extra needed here for that.
// ============================================================================

function HeroLightsOut({ children }: { children: React.ReactElement }) {
  const heroRef = useRef<HTMLDivElement>(null);
  const shouldReduceMotion = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: heroRef, offset: ['start start', 'end start'] });
  const smoothed = useSpring(scrollYProgress, { stiffness: 90, damping: 20, mass: 0.5 });
  const overlayOpacity = useTransform(shouldReduceMotion ? scrollYProgress : smoothed, [0, 1], [0, 0.9]);

  return (
    <div ref={heroRef} data-hero-root className="relative">
      {children}
      {/* Kill-the-seam: a static (non-animated) fade of the hero's own
          bottom ~30% into the exact sampled seam color, so the hard edge
          between the photo and page 1's background never shows regardless
          of scroll position. */}
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0"
        style={{ zIndex: 22, height: '30%', background: `linear-gradient(to bottom, transparent, ${PAGE1.bg})` }}
      />
      {/* Below the header's z-40 (explicit, not relying on stacking-order
          defaults) so the nav always stays fully visible regardless of how
          dark this gets. */}
      <motion.div
        className="pointer-events-none absolute inset-0"
        style={{ zIndex: 30, background: PAGE1.bg, opacity: overlayOpacity }}
      />
    </div>
  );
}

// ============================================================================
// "The Last Light" - a single soft amber glow that starts centered on the
// laptop screen, travels down (translateY only, spring-smoothed) as the
// hero dims, and lands centered behind page 1's headline, then holds as a
// steady backlight before fading out as page 1 scrolls past. No filter/
// blur anywhere - the softness is entirely the radial-gradient's own
// transparent falloff. Desktop only; phones get no glow at all (the
// explicit "no-glow-travel" fallback). Reduced motion renders the landed/
// backlight state directly, with no scroll-linked travel.
// ============================================================================

interface GlowGeo {
  scrollA: number;
  scrollB: number;
  startY: number;
  endY: number;
  laptopX: number;
  headlineX: number;
}

function measureGlowGeo(): GlowGeo | null {
  const heroEl = document.querySelector('[data-hero-root]') as HTMLElement | null;
  const laptopEl = document.querySelector('[data-laptop-anchor]') as HTMLElement | null;
  const headlineEl = document.querySelector('[data-headline-anchor]') as HTMLElement | null;
  if (!heroEl || !laptopEl || !headlineEl) return null;

  const scrollY = window.scrollY;
  const vh = window.innerHeight;
  const heroRect = heroEl.getBoundingClientRect();
  const laptopRect = laptopEl.getBoundingClientRect();

  const heroDocTop = heroRect.top + scrollY;
  const scrollA = heroDocTop + 0.3 * heroRect.height;
  const scrollB = headlineTriggerScrollY(headlineEl);

  const laptopDocCenterY = laptopRect.top + scrollY + laptopRect.height / 2;
  const startY = laptopDocCenterY - scrollA;
  const endY = 0.4 * vh;

  const laptopX = laptopRect.left + laptopRect.width / 2;
  const headlineRect = headlineEl.getBoundingClientRect();
  const headlineX = headlineRect.left + headlineRect.width / 2;

  return { scrollA, scrollB, startY, endY, laptopX, headlineX };
}

function LastLightGlow() {
  const shouldReduceMotion = useReducedMotion();
  const [desktop, setDesktop] = useState(true);
  const [geo, setGeo] = useState<GlowGeo | null>(null);
  const { scrollY } = useScroll();
  const smoothScrollY = useSpring(scrollY, { stiffness: 90, damping: 20, mass: 0.5 });

  useEffect(() => {
    const mql = window.matchMedia('(min-width: 768px)');
    setDesktop(mql.matches);
    const handler = (e: MediaQueryListEvent) => setDesktop(e.matches);
    mql.addEventListener('change', handler);
    return () => mql.removeEventListener('change', handler);
  }, []);

  useEffect(() => {
    const measure = () => setGeo(measureGlowGeo());
    measure();
    const late = setTimeout(measure, 350); // catches late web-font layout shifts
    window.addEventListener('resize', measure);
    return () => { window.removeEventListener('resize', measure); clearTimeout(late); };
  }, []);

  // Beyond landing (scrollB): a short settle from full brightness down to a
  // steady 0.6 backlight, held for the stretch while page 1 is onscreen,
  // then faded out over the next 400px as page 1 scrolls past. These two
  // extra distances aren't given exact numbers in the brief - 300px/400px
  // are a reasonable default, called out in the report.
  const settleEnd = geo ? geo.scrollB + 300 : 1;
  const leaveStart = geo ? geo.scrollB + 900 : 2;
  const leaveEnd = geo ? geo.scrollB + 1300 : 3;

  const yDomain = geo ? [geo.scrollA, geo.scrollB] : [0, 1];
  const xDomain = geo ? [geo.scrollA, geo.scrollB] : [0, 1];
  const opacityDomain = geo ? [geo.scrollA, geo.scrollB, settleEnd, leaveStart, leaveEnd] : [0, 1, 2, 3, 4];

  const y = useTransform(smoothScrollY, yDomain, geo ? [geo.startY, geo.endY] : [0, 0], { clamp: true });
  const x = useTransform(smoothScrollY, xDomain, geo ? [geo.laptopX, geo.headlineX] : [0, 0], { clamp: true });
  const scale = useTransform(smoothScrollY, yDomain, [1, 1.6], { clamp: true });
  const opacity = useTransform(smoothScrollY, opacityDomain, [0, 1, 0.6, 0.6, 0], { clamp: true });

  if (!desktop || !geo) return null;

  if (shouldReduceMotion) {
    // Final (landed, backlit) state only - no travel.
    return (
      <div
        className="pointer-events-none fixed"
        style={{
          zIndex: 32,
          left: geo.headlineX - 190,
          top: geo.endY - 190,
          width: 380,
          height: 380,
          transform: 'scale(1.6)',
          opacity: 0.6,
          borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(217,165,91,0.5) 0%, transparent 70%)',
        }}
      />
    );
  }

  return (
    <motion.div
      className="pointer-events-none fixed"
      style={{
        zIndex: 32,
        left: -190,
        top: -190,
        width: 380,
        height: 380,
        borderRadius: '50%',
        background: 'radial-gradient(circle, rgba(217,165,91,0.5) 0%, transparent 70%)',
        x,
        y,
        scale,
        opacity,
      }}
    />
  );
}

export default function RealtimeDive({ children }: { children: React.ReactNode }) {
  if (!isValidElement(children)) return <>{children}</>;
  return (
    <>
      <HeroLightsOut>{children}</HeroLightsOut>
      <LastLightGlow />
      <Section01Real />
      {/* One shared, static, low-opacity grain layer over the whole page
          (fixed - covers the hero and page 1 alike, not per-section) -
          no mix-blend-mode, just plain low opacity. */}
      <div
        className="pointer-events-none fixed inset-0"
        style={{
          zIndex: 38,
          opacity: 0.05,
          backgroundImage:
            "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='140' height='140'><filter id='g'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/></filter><rect width='100%25' height='100%25' filter='url(%23g)'/></svg>\")",
          backgroundSize: '180px 180px',
        }}
      />
    </>
  );
}
