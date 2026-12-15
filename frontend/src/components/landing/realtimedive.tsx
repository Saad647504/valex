'use client';

import { isValidElement, useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence, useScroll, useTransform, useSpring, useReducedMotion, useMotionValueEvent } from 'framer-motion';
import { MousePointer2, MessageSquare, Hand } from 'lucide-react';
import {
  DndContext, DragOverlay, PointerSensor, TouchSensor, KeyboardSensor,
  useSensor, useSensors, useDraggable, useDroppable,
  type DragStartEvent, type DragEndEvent,
} from '@dnd-kit/core';
import { THEME } from '@/components/herolaptop/theme';

const EASE = [0.22, 1, 0.36, 1] as const;
const LOOP_SECONDS = 5;
const IDLE_RESUME_MS = 6000;
const SYNC_DELAY_MS = 300;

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

// Who's "online" in each window's title bar - purely decorative, static.
function PresenceAvatars() {
  return (
    <div className="ml-auto flex items-center -space-x-1.5">
      {['M', 'J', 'S'].map((initials, i) => (
        <span key={initials} className="relative block" style={{ zIndex: 3 - i }}>
          <Avatar initials={initials} size={15} />
          {i === 0 && (
            <span
              className="absolute -bottom-0.5 -right-0.5 h-1.5 w-1.5 rounded-full"
              style={{ background: '#28c840', boxShadow: `0 0 0 1.5px ${THEME.bg}` }}
            />
          )}
        </span>
      ))}
    </div>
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

const ALL_CARDS: CardData[] = [
  { id: 'c1', title: 'Design onboarding flow', priority: 'medium', label: 'design', assignee: 'AM', due: 'Oct 12', comments: 2 },
  { id: 'c2', title: 'Refactor auth middleware', priority: 'medium', label: 'backend', assignee: 'JD', due: 'Oct 11', comments: 1 },
  { id: 'c3', title: 'Ship v1.2', priority: 'low', label: 'frontend', assignee: 'AM', due: 'Oct 8', comments: 4 },
  { id: 'drag', title: 'Fix mobile nav overflow', priority: 'high', label: 'frontend', assignee: 'SK', due: 'Oct 9', comments: 3 },
];
const CARDS_BY_ID: Record<string, CardData> = Object.fromEntries(ALL_CARDS.map(c => [c.id, c]));

const COLUMN_NAMES = ['To Do', 'In Progress', 'Done'] as const;
type ColumnName = typeof COLUMN_NAMES[number];
const COLUMN_DOT: Record<ColumnName, string> = {
  'To Do': THEME.pastel.lavender,
  'In Progress': THEME.pastel.yellow,
  Done: THEME.pastel.mint,
};
const INITIAL_COLUMNS: Record<ColumnName, string[]> = {
  'To Do': ['c1'],
  'In Progress': ['c2', 'drag'],
  Done: ['c3'],
};

function findColumnOf(columns: Record<string, string[]>, cardId: string): string | null {
  for (const name of COLUMN_NAMES) if (columns[name]?.includes(cardId)) return name;
  return null;
}
function moveCardInColumns(columns: Record<string, string[]>, cardId: string, from: string, to: string): Record<string, string[]> {
  if (from === to) return columns;
  return { ...columns, [from]: columns[from].filter(id => id !== cardId), [to]: [...columns[to], cardId] };
}
// The automatic demo's own ping-pong: 'drag' card shuttles between
// In Progress and Done, forever, as long as nothing else has moved it.
function nextScriptedMove(columns: Record<string, string[]>): { cardId: string; from: string; to: string } | null {
  if (columns['In Progress']?.includes('drag')) return { cardId: 'drag', from: 'In Progress', to: 'Done' };
  if (columns.Done?.includes('drag')) return { cardId: 'drag', from: 'Done', to: 'In Progress' };
  return null;
}

// A thin blinking caret, used only while Jordan's own title edit is "typing".
function TypingCursor() {
  return (
    <motion.span
      className="ml-0.5 inline-block"
      style={{ width: 1.5, height: 11, background: THEME.ink, verticalAlign: 'text-bottom' }}
      animate={{ opacity: [1, 1, 0, 0] }}
      transition={{ duration: 0.9, repeat: Infinity, times: [0, 0.5, 0.5, 1] }}
    />
  );
}

function MiniCard({ card, style, titleOverride, typing }: { card: CardData; style?: React.CSSProperties; titleOverride?: string; typing?: boolean }) {
  const label = LABEL_PASTEL[card.label];
  return (
    <div
      className="rounded-[8px] p-2.5"
      style={{ background: THEME.surface, border: `1px solid ${THEME.line}`, boxShadow: '0 1px 3px rgba(26,26,26,0.05)', ...style }}
    >
      <div className="text-[12px] font-semibold leading-snug" style={{ color: THEME.ink }}>
        {titleOverride ?? card.title}
        {typing && <TypingCursor />}
      </div>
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

// Droppable column / draggable card - Maya's board only (the interactive
// one). Jordan's board renders the plain, non-interactive version below.
function MayaColumnDropZone({ name, children }: { name: string; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: name });
  return (
    <div
      ref={setNodeRef}
      data-column={name}
      data-board="maya"
      className="flex flex-col gap-1.5 rounded-lg p-2 motion-safe:transition-colors motion-safe:duration-150"
      style={{ background: isOver ? 'rgba(217,165,91,0.14)' : THEME.surfaceAlt, border: `1px solid ${isOver ? PAGE1.amber : THEME.line}` }}
    >
      {children}
    </div>
  );
}
function MayaDraggableCard({ id, children }: { id: string; children: React.ReactNode }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id });
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      data-card-id={id}
      data-board="maya"
      style={{ opacity: isDragging ? 0.3 : 1, touchAction: 'none', cursor: 'grab' }}
    >
      {children}
    </div>
  );
}

function BoardColumns({
  columns,
  boardName,
  cascade,
  cascadeDelay = 0,
  instant,
  interactive,
  titleOverrides,
  typingCardId,
  flashCardId,
}: {
  columns: Record<string, string[]>;
  boardName: 'maya' | 'jordan';
  cascade?: boolean;
  cascadeDelay?: number;
  instant?: boolean;
  interactive?: boolean;
  titleOverrides?: Record<string, string>;
  typingCardId?: string | null;
  flashCardId?: string | null;
}) {
  let cardIndex = 0;
  return (
    <div className="grid grid-cols-3 gap-2.5">
      {COLUMN_NAMES.map(colName => {
        const ids = columns[colName] ?? [];
        const colContent = (
          <>
            <div className="flex items-center gap-1.5 px-1 text-[10px] font-semibold" style={{ color: THEME.muted }}>
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: COLUMN_DOT[colName] }} />
              {colName}
            </div>
            <div className="flex flex-col gap-1.5">
              {ids.map(id => {
                const card = CARDS_BY_ID[id];
                if (!card) return null;
                const delay = cascadeDelay + cardIndex * 0.06;
                cardIndex += 1;
                const cardEl = (
                  <motion.div
                    layoutId={`${boardName}-${id}`}
                    initial={instant ? false : { y: -16, opacity: 0 }}
                    animate={instant || cascade ? { y: 0, opacity: 1 } : undefined}
                    transition={{ type: 'spring', stiffness: 380, damping: 24, delay }}
                    style={{ position: 'relative' }}
                  >
                    {flashCardId === id && (
                      <motion.div
                        className="pointer-events-none absolute -inset-1 rounded-[10px]"
                        style={{ background: THEME.amberSoft }}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: [0, 1, 0] }}
                        transition={{ duration: 0.9, ease: EASE }}
                      />
                    )}
                    <MiniCard card={card} titleOverride={titleOverrides?.[id]} typing={typingCardId === id} />
                  </motion.div>
                );
                return interactive ? (
                  <MayaDraggableCard key={id} id={id}>{cardEl}</MayaDraggableCard>
                ) : (
                  <div key={id} data-card-id={id} data-board={boardName}>{cardEl}</div>
                );
              })}
            </div>
          </>
        );
        return interactive ? (
          <MayaColumnDropZone key={colName} name={colName}>{colContent}</MayaColumnDropZone>
        ) : (
          <div
            key={colName}
            data-column={colName}
            data-board={boardName}
            className="flex flex-col gap-1.5 rounded-lg p-2"
            style={{ background: THEME.surfaceAlt, border: `1px solid ${THEME.line}` }}
          >
            {colContent}
          </div>
        );
      })}
    </div>
  );
}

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
        <PresenceAvatars />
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

// ---- Ambient cursor (Maya/Jordan idle wander) ----

// `entranceDelay` flies the cursor in from 200px off-screen left along a
// shallow curve (an intermediate keyframe bends the path instead of a
// straight line) once, then the normal repeating ambient path takes over
// from wherever it lands - two nested motion.divs so the one-time entrance
// and the repeat:Infinity loop don't fight over the same `animate` target.
// The ambient loop only runs once `active` (gated by loopActive, off under
// reduced motion - "no automatic demo").
function AmbientCursor({ name, color, path, offset = 0, entranceDelay, active }: { name: string; color: string; path: { x: number; y: number }[]; offset?: number; entranceDelay?: number; active: boolean }) {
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
        animate={active ? { x: path.map(p => p.x), y: path.map(p => p.y) } : { x: 0, y: 0 }}
        transition={active ? { duration: LOOP_SECONDS, repeat: Infinity, ease: 'easeInOut', delay: flying ? entranceDelay! + 0.7 + offset : offset } : { duration: 0.3 }}
      >
        <MousePointer2 size={14} color={color} fill={color} />
        <span className="whitespace-nowrap rounded-full px-1.5 py-0.5 text-[9px] font-bold text-white" style={{ background: color }}>{name}</span>
      </motion.div>
    </motion.div>
  );
}

// A single SVG stroke carries the "synced" light across the seam - one
// one-shot pulse per sync event (remounted via `pulseKey` as its React key),
// not an infinite loop anymore now that syncing is event-driven.
function SyncStream({ pulseKey }: { pulseKey: number }) {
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
      {pulseKey > 0 && (
        <motion.path
          key={pulseKey}
          d="M 46 54 Q 50 46 54 54"
          fill="none"
          stroke="url(#syncStreamGrad)"
          strokeWidth={0.6}
          strokeLinecap="round"
          strokeDasharray="8 80"
          vectorEffect="non-scaling-stroke"
          initial={{ strokeDashoffset: 8, opacity: 0 }}
          animate={{ strokeDashoffset: -88, opacity: [0, 1, 1, 0] }}
          transition={{ duration: 0.9, ease: 'linear', times: [0, 0.25, 0.75, 1] }}
        />
      )}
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

  const [mayaColumns, setMayaColumns] = useState<Record<string, string[]>>(INITIAL_COLUMNS);
  const [jordanColumns, setJordanColumns] = useState<Record<string, string[]>>(INITIAL_COLUMNS);
  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const [activeDragWidth, setActiveDragWidth] = useState(180);
  const [flashCardId, setFlashCardId] = useState<string | null>(null);
  const [syncPulse, setSyncPulse] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [jordanEditedC2, setJordanEditedC2] = useState(false);
  const [jordanTyping, setJordanTyping] = useState(false);

  const lastInteractionRef = useRef(0);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const toastTimerRef = useRef<ReturnType<typeof setTimeout>>();

  const syncToJordan = useCallback((cardId: string, from: string, to: string) => {
    setTimeout(() => {
      setJordanColumns(prev => moveCardInColumns(prev, cardId, from, to));
      setSyncPulse(p => p + 1);
      setFlashCardId(cardId);
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
      flashTimerRef.current = setTimeout(() => setFlashCardId(null), 900);
      const title = CARDS_BY_ID[cardId]?.title ?? '';
      setToast(`Maya moved '${title}'`);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      toastTimerRef.current = setTimeout(() => setToast(null), 2000);
    }, SYNC_DELAY_MS);
  }, []);

  useEffect(() => () => {
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
  }, []);

  // Automatic demo: a ping-pong move every LOOP_SECONDS, paused while the
  // visitor is interacting and resumed after IDLE_RESUME_MS of quiet. Off
  // entirely under reduced motion ("no automatic demo") and before the
  // entrance's own loop-active moment (unchanged timing, see Section01Real).
  useEffect(() => {
    if (instant || !loopActive) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      if (cancelled) return;
      const idleFor = Date.now() - lastInteractionRef.current;
      if (idleFor < IDLE_RESUME_MS) {
        timer = setTimeout(tick, 1000);
        return;
      }
      setMayaColumns(prev => {
        const move = nextScriptedMove(prev);
        if (!move) return prev;
        syncToJordan(move.cardId, move.from, move.to);
        return moveCardInColumns(prev, move.cardId, move.from, move.to);
      });
      timer = setTimeout(tick, LOOP_SECONDS * 1000);
    };
    timer = setTimeout(tick, LOOP_SECONDS * 1000);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [instant, loopActive, syncToJordan]);

  // Jordan edits a card title every ~8s - a blinking cursor, a few
  // characters typed, then it "saves" (toggles between two titles so it
  // keeps happening instead of only once). Off under reduced motion.
  useEffect(() => {
    if (instant || !loopActive) return;
    let cancelled = false;
    const run = () => {
      if (cancelled) return;
      setJordanTyping(true);
      setTimeout(() => {
        if (cancelled) return;
        setJordanEditedC2(v => !v);
        setJordanTyping(false);
      }, 650);
    };
    const interval = setInterval(run, 8000);
    return () => { cancelled = true; clearInterval(interval); };
  }, [instant, loopActive]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 8 } }),
    useSensor(KeyboardSensor),
  );

  const handleDragStart = (e: DragStartEvent) => {
    lastInteractionRef.current = Date.now();
    setActiveDragId(String(e.active.id));
    setActiveDragWidth(e.active.rect.current.initial?.width ?? 180);
  };
  const handleDragEnd = (e: DragEndEvent) => {
    lastInteractionRef.current = Date.now();
    setActiveDragId(null);
    const cardId = String(e.active.id);
    const overId = e.over?.id ? String(e.over.id) : null;
    if (!overId) return;
    const from = findColumnOf(mayaColumns, cardId);
    if (!from || from === overId) return;
    setMayaColumns(prev => moveCardInColumns(prev, cardId, from, overId));
    syncToJordan(cardId, from, overId);
  };
  const handleDragCancel = () => {
    lastInteractionRef.current = Date.now();
    setActiveDragId(null);
  };

  const jordanTitleOverrides = jordanEditedC2 ? { c2: 'Refactor auth middleware v2' } : undefined;

  const subDelay = instant ? 0 : 0.7;
  const pillDelay = instant ? 0 : (desktop ? 2.5 : 1.0);
  const hintDelay = instant ? 0 : 0.9;

  // Mobile/reduced-motion fallback: windows just fade up as one block, no
  // 3D stand-up, no card cascade, no cursor fly-in curve.
  const windowFadeUp = (delay: number) => (instant
    ? undefined
    : { initial: { opacity: 0, y: 16 }, animate: started ? { opacity: 1, y: 0 } : undefined, transition: { duration: 0.45, ease: EASE, delay } });

  return (
    <div className="relative flex w-full flex-col px-6 py-12 md:px-16 md:py-20" style={{ background: PAGE1.bg, zIndex: 33 }}>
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

      <div className="relative mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 md:gap-8" style={{ perspective: desktop ? 1200 : undefined }}>
        <div>
          <motion.div
            className="mb-2 flex items-center gap-1.5 text-[12px]"
            style={{ color: PAGE1.muted }}
            initial={instant ? false : { opacity: 0 }}
            animate={instant || started ? { opacity: 1 } : undefined}
            transition={{ duration: 0.4, ease: EASE, delay: hintDelay }}
          >
            <Hand size={13} />
            Try it: drag a card
          </motion.div>
          <motion.div className="relative" {...(desktop ? {} : windowFadeUp(0.2))}>
            <BrowserWindow name="Maya" initials="M" standUp={desktop ? { delay: 0.5, started, instant } : undefined}>
              <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd} onDragCancel={handleDragCancel}>
                <BoardColumns
                  columns={mayaColumns}
                  boardName="maya"
                  interactive
                  cascade={desktop ? started : true}
                  cascadeDelay={1.2}
                  instant={!desktop || instant}
                />
                <DragOverlay>
                  {activeDragId ? (
                    <div style={{ width: activeDragWidth }}>
                      <MiniCard card={CARDS_BY_ID[activeDragId]} style={{ boxShadow: '0 14px 30px rgba(0,0,0,0.35)', cursor: 'grabbing' }} />
                    </div>
                  ) : null}
                </DragOverlay>
              </DndContext>
            </BrowserWindow>
            <AmbientCursor name="Maya" color={PAGE1.amber} active={loopActive && !instant} entranceDelay={desktop && !instant ? 1.8 : undefined} path={[
              { x: 0, y: 0 }, { x: 8, y: -4 }, { x: 40, y: 30 }, { x: 40, y: 30 }, { x: 10, y: 6 }, { x: 0, y: 0 },
            ]} />
          </motion.div>
        </div>

        <motion.div className="relative" {...(desktop ? {} : windowFadeUp(0.35))}>
          <BrowserWindow name="Jordan" initials="J" standUp={desktop ? { delay: 0.65, started, instant } : undefined}>
            <BoardColumns
              columns={jordanColumns}
              boardName="jordan"
              cascade={desktop ? started : true}
              cascadeDelay={1.35}
              instant={!desktop || instant}
              titleOverrides={jordanTitleOverrides}
              typingCardId={jordanTyping ? 'c2' : null}
              flashCardId={flashCardId}
            />
            <AnimatePresence>
              {toast && (
                <motion.div
                  className="absolute bottom-3 right-3 max-w-[220px] rounded-lg px-3 py-2 text-[11px] font-medium shadow-lg"
                  style={{ background: PAGE1.surface, border: `1px solid ${PAGE1.line}`, color: PAGE1.ink }}
                  initial={{ opacity: 0, x: 24 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 24 }}
                  transition={{ duration: 0.3, ease: EASE }}
                >
                  {toast}
                </motion.div>
              )}
            </AnimatePresence>
          </BrowserWindow>
          <AmbientCursor name="Jordan" color="#6b8f9e" offset={0.6} active={loopActive && !instant} entranceDelay={desktop && !instant ? 2.0 : undefined} path={[
            { x: 0, y: 0 }, { x: -10, y: 8 }, { x: 10, y: -6 }, { x: 0, y: 10 }, { x: -6, y: 0 }, { x: 0, y: 0 },
          ]} />
        </motion.div>

        <SyncStream pulseKey={syncPulse} />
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
// "The Last Light" - a single soft amber glow (outer soft halo + a brighter
// inner core) that starts centered on the laptop screen, travels down
// (translateY only, spring-smoothed) as the hero dims, and lands centered
// behind page 1's headline, then holds as a steady backlight before fading
// out as page 1 scrolls past. No filter/blur anywhere - the softness is
// entirely the radial-gradient's own transparent falloff. Desktop only;
// phones get no glow at all (the explicit "no-glow-travel" fallback).
// Reduced motion renders the landed/backlight state directly, with no
// scroll-linked travel.
// ============================================================================

const GLOW_OUTER_SIZE = 520;
const GLOW_INNER_SIZE = 160;
const GLOW_OUTER_BG = 'radial-gradient(circle, rgba(217,165,91,0.9) 0%, transparent 70%)';
const GLOW_INNER_BG = 'radial-gradient(circle, rgba(240,200,140,0.9) 0%, transparent 100%)';

function GlowLayers() {
  return (
    <>
      <div
        className="absolute left-0 top-0 rounded-full"
        style={{ width: GLOW_OUTER_SIZE, height: GLOW_OUTER_SIZE, marginLeft: -GLOW_OUTER_SIZE / 2, marginTop: -GLOW_OUTER_SIZE / 2, background: GLOW_OUTER_BG }}
      />
      <div
        className="absolute left-0 top-0 rounded-full"
        style={{ width: GLOW_INNER_SIZE, height: GLOW_INNER_SIZE, marginLeft: -GLOW_INNER_SIZE / 2, marginTop: -GLOW_INNER_SIZE / 2, background: GLOW_INNER_BG }}
      />
    </>
  );
}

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

  // Beyond landing (scrollB): a quick dip from 1.0 to the steady 0.8
  // backlight, held for the stretch while page 1 is onscreen, then faded
  // out over the next 400px as page 1 scrolls past. These two extra
  // distances aren't given exact numbers in the brief - 300px/400px are a
  // reasonable default, called out in the report.
  const settleEnd = geo ? geo.scrollB + 300 : 1;
  const leaveStart = geo ? geo.scrollB + 900 : 2;
  const leaveEnd = geo ? geo.scrollB + 1300 : 3;

  const yDomain = geo ? [geo.scrollA, geo.scrollB] : [0, 1];
  const xDomain = geo ? [geo.scrollA, geo.scrollB] : [0, 1];
  // Opacity snaps to fully visible right as the travel begins (a 50px
  // lead-in, not a slow fade) - it must read as clearly visible the moment
  // it leaves the laptop screen, not fade in gradually.
  const opacityDomain = geo ? [geo.scrollA - 50, geo.scrollA, geo.scrollB, settleEnd, leaveStart, leaveEnd] : [0, 1, 2, 3, 4, 5];

  const y = useTransform(smoothScrollY, yDomain, geo ? [geo.startY, geo.endY] : [0, 0], { clamp: true });
  const x = useTransform(smoothScrollY, xDomain, geo ? [geo.laptopX, geo.headlineX] : [0, 0], { clamp: true });
  const scale = useTransform(smoothScrollY, yDomain, [1, 1.6], { clamp: true });
  const opacity = useTransform(smoothScrollY, opacityDomain, [0, 1, 1, 0.8, 0.8, 0], { clamp: true });

  if (!desktop || !geo) return null;

  if (shouldReduceMotion) {
    // Final (landed, backlit) state only - no travel.
    return (
      <div
        className="pointer-events-none fixed"
        style={{ zIndex: 32, left: geo.headlineX, top: geo.endY, transform: 'scale(1.6)', opacity: 0.8 }}
      >
        <GlowLayers />
      </div>
    );
  }

  return (
    <motion.div
      className="pointer-events-none fixed left-0 top-0"
      style={{ zIndex: 32, x, y, scale, opacity }}
    >
      <GlowLayers />
    </motion.div>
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
