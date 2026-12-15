'use client';

import { isValidElement, useEffect, useRef, useState } from 'react';
import { motion, useScroll, useTransform, useSpring, useReducedMotion } from 'framer-motion';
import { MousePointer2, MessageSquare } from 'lucide-react';
import { THEME } from '@/components/herolaptop/theme';

const EASE = [0.22, 1, 0.36, 1] as const;
const LOOP_SECONDS = 5;

// Page 1 (and everything below it) is dark - its own palette, separate
// from THEME below. THEME stays light and is used ONLY by the app windows
// (BrowserWindow/MiniCard/BoardColumns) - they read as real screens glowing
// in a dark room, not as part of the dark page around them.
const PAGE1 = {
  bg: '#0f0d0b',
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

// Spring drop-in once booted (0.85 -> 1 scale, 12px y, staggered per card
// by the caller via `transition.delay`); avatar pops in slightly after via
// its own nested delay. Before boot, renders a shimmering skeleton instead
// so there's never an empty card-shaped hole.
function MiniCard({ card, style, booted = true, delay = 0 }: { card: CardData; style?: React.CSSProperties; booted?: boolean; delay?: number }) {
  const label = LABEL_PASTEL[card.label];
  if (!booted) {
    return (
      <div className="rounded-[8px] p-2.5" style={{ background: THEME.surface, border: `1px solid ${THEME.line}`, ...style }}>
        <div className="relative h-3 w-4/5 overflow-hidden rounded" style={{ background: THEME.surfaceAlt }}>
          <motion.div
            className="absolute inset-y-0 w-1/3"
            style={{ background: 'linear-gradient(90deg, transparent, rgba(26,26,26,0.06), transparent)' }}
            animate={{ x: ['-100%', '250%'] }}
            transition={{ duration: 0.9, repeat: Infinity, ease: 'linear' }}
          />
        </div>
        <div className="mt-2 flex gap-1">
          <div className="h-3 w-10 rounded-full" style={{ background: THEME.surfaceAlt }} />
          <div className="h-3 w-12 rounded-full" style={{ background: THEME.surfaceAlt }} />
        </div>
      </div>
    );
  }
  return (
    <motion.div
      className="rounded-[8px] p-2.5"
      style={{ background: THEME.surface, border: `1px solid ${THEME.line}`, boxShadow: '0 1px 3px rgba(26,26,26,0.05)', ...style }}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 420, damping: 26, delay }}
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
          <motion.div initial={{ scale: 0.85 }} animate={{ scale: 1 }} transition={{ duration: 0.25, delay: delay + 0.15 }}>
            <Avatar initials={card.assignee} size={16} />
          </motion.div>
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

interface WakeState {
  /* 0->1 reveal delay/duration for the light-sweep + cover, desktop only -
     undefined on mobile/reduced-motion, which just fade the whole window. */
  reveal?: { delay: number };
}

function BrowserWindow({
  name,
  initials,
  wake,
  children,
}: {
  name: string;
  initials: string;
  wake: WakeState;
  children: React.ReactNode;
}) {
  const sweeping = wake.reveal !== undefined;
  return (
    // Light theme, deliberately - reads as a real screen glowing in a dark
    // room, not part of the dark page around it. The glow is a static
    // box-shadow (not animated), so it costs nothing per frame. Chrome
    // (traffic lights, title) is always visible; only the content area gets
    // covered pre-reveal, and all the real content is in the DOM from the
    // start underneath that cover - never an empty window filling in later.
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
        {sweeping && (
          <>
            <motion.div
              className="pointer-events-none absolute inset-x-0 top-0"
              style={{ background: PAGE1.bg, transformOrigin: 'bottom' }}
              initial={{ scaleY: 1 }}
              animate={{ scaleY: 0 }}
              transition={{ duration: 0.5, ease: EASE, delay: wake.reveal!.delay }}
            />
            <motion.div
              className="pointer-events-none absolute inset-x-0 h-12"
              style={{ background: 'linear-gradient(180deg, transparent, rgba(239,230,214,0.5), transparent)', top: 0 }}
              initial={{ y: 0, opacity: 0 }}
              animate={{ y: ['0%', '900%'], opacity: [0, 0.8, 0] }}
              transition={{ duration: 0.5, ease: 'linear', delay: wake.reveal!.delay }}
            />
          </>
        )}
      </div>
    </div>
  );
}

function BoardColumns({
  board,
  extra,
  booted = true,
  cardDelay = 0,
}: {
  board: Record<string, CardData[]>;
  extra?: Partial<Record<string, React.ReactNode>>;
  booted?: boolean;
  cardDelay?: number;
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
              const delay = cardDelay + cardIndex * 0.05;
              cardIndex += 1;
              return <MiniCard key={card.id} card={card} booted={booted} delay={delay} />;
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
function LiveActivityCard({ active, typeFirstDelay }: { active: boolean; typeFirstDelay?: number }) {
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
        }, 28);
      }, typeFirstDelay));
    }
    return () => { timeouts.forEach(clearTimeout); if (charInterval) clearInterval(charInterval); };
  }, [active, typeFirstDelay]);

  return (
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
}

// ---- Ambient cursor + drag/sync choreography (time-based loop) ----

// `entranceDelay` flies the cursor in from off-screen left once (opacity +
// x/y), then the normal repeating ambient path takes over from wherever it
// lands - two nested motion.divs so the one-time entrance and the
// repeat:Infinity loop don't fight over the same `animate` target.
function AmbientCursor({ name, color, path, offset = 0, entranceDelay }: { name: string; color: string; path: { x: number; y: number }[]; offset?: number; entranceDelay?: number }) {
  const flying = entranceDelay !== undefined;
  return (
    <motion.div
      className="pointer-events-none absolute left-8 top-16 z-20"
      initial={flying ? { opacity: 0, x: -140, y: 14 } : undefined}
      animate={flying ? { opacity: 1, x: 0, y: 0 } : undefined}
      transition={flying ? { duration: 0.4, ease: EASE, delay: entranceDelay } : undefined}
    >
      <motion.div
        className="flex items-center gap-1"
        animate={{ x: path.map(p => p.x), y: path.map(p => p.y) }}
        transition={{ duration: LOOP_SECONDS, repeat: Infinity, ease: 'easeInOut', delay: flying ? entranceDelay! + 0.4 + offset : offset }}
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

// Headline word slide-up: each line sits in its own overflow-hidden mask;
// words are direct motion children (translateY only) so the reveal is
// masked within the line's own box instead of spilling above it.
const HEADLINE_WORDS: { text: string; color: string; block?: boolean }[] = [
  { text: 'Real-time.', color: PAGE1.ink, block: true },
  { text: 'No', color: PAGE1.amber },
  { text: 'refresh.', color: PAGE1.amber },
];

function HeadlineWord({ word, index, started, instant }: { word: typeof HEADLINE_WORDS[number]; index: number; started: boolean; instant: boolean }) {
  return (
    <span className="overflow-hidden" style={{ display: word.block ? 'block' : 'inline-block' }}>
      <motion.span
        style={{ display: 'inline-block', color: word.color }}
        initial={instant ? false : { y: '100%' }}
        animate={instant || started ? { y: 0 } : undefined}
        transition={{ duration: 0.6, ease: EASE, delay: instant ? 0 : index * 0.07 }}
      >
        {word.text}
      </motion.span>
    </span>
  );
}

interface Entrance {
  started: boolean;
  booted: boolean;
  loopActive: boolean;
  desktop: boolean;
  instant: boolean;
}

function Section01Content({ entrance }: { entrance: Entrance }) {
  const { started, booted, loopActive, desktop, instant } = entrance;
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

  const subDelay = instant ? 0 : (HEADLINE_WORDS.length - 1) * 0.07 + 0.6 + 0.05;
  const bootDelay = instant ? 0 : 1.1;
  const windowFade = (delay: number) => (instant
    ? undefined
    : { initial: { opacity: 0 }, animate: started ? { opacity: 1 } : undefined, transition: { duration: 0.4, ease: EASE, delay } });

  return (
    <div className="flex w-full flex-col px-6 py-12 md:px-16 md:py-20" style={{ background: PAGE1.bg }}>
      <div className="flex flex-col items-start justify-between gap-8 md:flex-row md:items-center">
        <div>
          <h2 className="font-heading text-[2.4rem] font-extrabold leading-[1.1] tracking-tight md:text-[3.6rem]">
            {HEADLINE_WORDS.map((word, i) => (
              <HeadlineWord key={word.text} word={word} index={i} started={started} instant={instant} />
            ))}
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
        <LiveActivityCard active={active} typeFirstDelay={instant ? undefined : 1900} />
      </div>

      <div className="relative mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 md:gap-8">
        <motion.div className="relative" ref={mayaBoardRef} {...(desktop ? {} : windowFade(0.2))}>
          <BrowserWindow name="Maya" initials="M" wake={{ reveal: desktop && !instant ? { delay: 0.5 } : undefined }}>
            <BoardColumns
              board={MAYA_BOARD}
              booted={desktop ? booted : true}
              cardDelay={bootDelay}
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
          <AmbientCursor name="Maya" color={PAGE1.amber} entranceDelay={instant ? undefined : 1.9} path={[
            { x: 0, y: 0 }, { x: 8, y: -4 }, { x: 40, y: 30 }, { x: 40, y: 30 }, { x: 10, y: 6 }, { x: 0, y: 0 },
          ]} />
        </motion.div>

        <motion.div className="relative" {...(desktop ? {} : windowFade(0.35))}>
          <BrowserWindow name="Jordan" initials="J" wake={{ reveal: desktop && !instant ? { delay: 0.65 } : undefined }}>
            <BoardColumns
              board={MAYA_BOARD}
              booted={desktop ? booted : true}
              cardDelay={bootDelay}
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
          <AmbientCursor name="Jordan" color="#6b8f9e" offset={0.6} entranceDelay={instant ? undefined : 2.0} path={[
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
          animate={instant ? undefined : (started ? { opacity: 1, scale: [1, 1, 1.06, 1] } : undefined)}
          transition={{ opacity: { duration: 0.3, delay: 2.4 }, scale: { duration: 0.4, delay: 2.4, times: [0, 0.3, 0.65, 1] } }}
        >
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: PAGE1.amber }} />
          Synced instantly
        </motion.span>
      </div>
    </div>
  );
}

// Plays once, ~2.5s, when section 01 is ~35% in view - ref-guarded so it
// never replays on scroll back up. Reduced motion (or the observer never
// firing, e.g. a tool that skips intersection events) shows the final
// state instantly - all content is already in the DOM either way, nothing
// mounts mid-animation.
function Section01Real() {
  const ref = useRef<HTMLDivElement>(null);
  const shouldReduceMotion = useReducedMotion();
  const [started, setStarted] = useState(false);
  const [booted, setBooted] = useState(false);
  const [loopActive, setLoopActive] = useState(false);
  const [desktop, setDesktop] = useState(true);
  const firedRef = useRef(false);

  useEffect(() => {
    const mql = window.matchMedia('(min-width: 768px)');
    setDesktop(mql.matches);
    const handler = (e: MediaQueryListEvent) => setDesktop(e.matches);
    mql.addEventListener('change', handler);
    return () => mql.removeEventListener('change', handler);
  }, []);

  useEffect(() => {
    if (shouldReduceMotion) { setStarted(true); setBooted(true); setLoopActive(true); return; }
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && !firedRef.current) {
        firedRef.current = true;
        observer.disconnect();
        setStarted(true);
        const timers = [
          setTimeout(() => setBooted(true), 1100),
          setTimeout(() => setLoopActive(true), 2300),
        ];
        return () => timers.forEach(clearTimeout);
      }
    }, { threshold: 0.35 });
    observer.observe(el);
    return () => observer.disconnect();
  }, [shouldReduceMotion]);

  const entrance: Entrance = { started, booted, loopActive, desktop, instant: !!shouldReduceMotion };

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
    <div ref={heroRef} className="relative">
      {children}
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

export default function RealtimeDive({ children }: { children: React.ReactNode }) {
  if (!isValidElement(children)) return <>{children}</>;
  return (
    <>
      <HeroLightsOut>{children}</HeroLightsOut>
      <Section01Real />
    </>
  );
}
