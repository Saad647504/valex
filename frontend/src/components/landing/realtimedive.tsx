'use client';

import { isValidElement, useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence, useScroll, useTransform, useSpring, useReducedMotion, useMotionValueEvent, type MotionValue } from 'framer-motion';
import { MousePointer2, MessageSquare, Search, Bell, Check } from 'lucide-react';
import { THEME } from '@/components/herolaptop/theme';

const EASE = [0.22, 1, 0.36, 1] as const;
const LOOP_SECONDS = 5;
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

function BoardColumns({
  columns,
  boardName,
  cascade,
  cascadeDelay = 0,
  instant,
  titleOverrides,
  typingCardId,
  flashCardId,
}: {
  columns: Record<string, string[]>;
  boardName: 'maya' | 'jordan';
  cascade?: boolean;
  cascadeDelay?: number;
  instant?: boolean;
  titleOverrides?: Record<string, string>;
  typingCardId?: string | null;
  flashCardId?: string | null;
}) {
  let cardIndex = 0;
  return (
    <div className="grid grid-cols-3 gap-2.5">
      {COLUMN_NAMES.map(colName => {
        const ids = columns[colName] ?? [];
        return (
          <div
            key={colName}
            data-column={colName}
            data-board={boardName}
            className="flex flex-col gap-1.5 rounded-lg p-2"
            style={{ background: THEME.surfaceAlt, border: `1px solid ${THEME.line}` }}
          >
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
                return (
                  <div key={id} data-card-id={id} data-board={boardName}>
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
                  </div>
                );
              })}
            </div>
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

// ---- Page 1 layered composition: 4 small floating UI pieces around the
// edges of the two windows. Light/THEME-styled like the windows themselves
// (not the dark PAGE1 palette) so they read as more native-app chrome, not
// page decoration. Desktop only - hidden on phones, where there's no room
// and no scroll-parallax layer to drive them anyway.

const PIECE_STYLE: React.CSSProperties = {
  background: THEME.bg,
  border: `1px solid ${THEME.line}`,
  boxShadow: '0 14px 30px rgba(0,0,0,0.35)',
};

function CommandChipPiece() {
  return (
    <div className="flex items-center gap-2 whitespace-nowrap rounded-full px-3 py-1.5" style={PIECE_STYLE}>
      <kbd className="rounded-[4px] border px-1 py-0.5 text-[10px] font-bold" style={{ borderColor: THEME.line, color: THEME.muted }}>
        ⌘K
      </kbd>
      <span className="flex items-center gap-1 text-[11px]" style={{ color: THEME.muted }}>
        <Search size={11} />
        Search tasks…
      </span>
    </div>
  );
}

function AssignNotificationPiece() {
  return (
    <div className="flex max-w-[190px] items-start gap-2 rounded-xl px-3 py-2" style={PIECE_STYLE}>
      <span className="mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full" style={{ background: THEME.amberSoft }}>
        <Bell size={11} color={THEME.amber} />
      </span>
      <div className="text-[11px] leading-snug" style={{ color: THEME.ink }}>
        <span className="font-semibold">Maya</span> assigned you &apos;Fix Safari layout&apos;
      </div>
    </div>
  );
}

function CommentBubblePiece() {
  return (
    <div className="flex max-w-[170px] items-start gap-2 rounded-xl px-3 py-2" style={PIECE_STYLE}>
      <Avatar initials="J" size={20} />
      <div className="text-[11px] leading-snug" style={{ color: THEME.ink }}>
        <span className="font-semibold">Jordan:</span> looks good, ship it
      </div>
    </div>
  );
}

function PriorityDropdownPiece() {
  const order: Array<'low' | 'medium' | 'high'> = ['low', 'medium', 'high'];
  return (
    <div className="overflow-hidden rounded-lg py-1" style={{ ...PIECE_STYLE, width: 108 }}>
      {order.map(p => {
        const selected = p === 'high';
        return (
          <div
            key={p}
            className="flex items-center justify-between px-2.5 py-1 text-[11px] font-semibold capitalize"
            style={{ background: selected ? PRIORITY_PASTEL_BG[p] : 'transparent', color: selected ? PRIORITY_PASTEL_INK[p] : THEME.muted }}
          >
            {p}
            {selected && <Check size={11} />}
          </div>
        );
      })}
    </div>
  );
}

type PieceCorner = 'tl' | 'tr' | 'bl' | 'br';
const PIECE_CORNER_STYLE: Record<PieceCorner, React.CSSProperties> = {
  tl: { top: -18, left: 6 },
  tr: { top: -18, right: 6 },
  bl: { bottom: -18, left: 6 },
  br: { bottom: -18, right: 6 },
};

// Outer div carries the continuous scroll-parallax (a plain style.y bound to
// a MotionValue); inner div carries the one-time entrance fade/slide (plain
// React-driven initial/animate) - kept on two separate elements since
// framer can't drive the same transform channel from both an external
// MotionValue and its own internal animate springs at once.
function FloatingPiece({
  corner,
  parallaxY,
  delay,
  started,
  instant,
  children,
}: {
  corner: PieceCorner;
  parallaxY: MotionValue<number>;
  delay: number;
  started: boolean;
  instant: boolean;
  children: React.ReactNode;
}) {
  return (
    <motion.div
      className="pointer-events-none absolute z-[22] hidden md:block"
      style={{ ...PIECE_CORNER_STYLE[corner], y: instant ? 0 : parallaxY }}
    >
      <motion.div
        initial={instant ? false : { opacity: 0, y: 10 }}
        animate={instant || started ? { opacity: 1, y: 0 } : undefined}
        transition={{ duration: 0.4, ease: EASE, delay }}
      >
        {children}
      </motion.div>
    </motion.div>
  );
}

// ---- "How it works" architecture strip - real stack only, no made-up
// numbers. A packet dot travels Maya -> Server -> Jordan each time a sync
// actually happens (same `syncPulse` counter that drives SyncStream above),
// plus a small "save" packet Server -> PostgreSQL at the same moment -
// re-keyed off `pulseKey` so it's a fresh one-shot run each time, same
// pattern as SyncStream's own pulse.

function ArchNode({ label, sub }: { label: string; sub: string }) {
  return (
    <div className="flex-shrink-0 whitespace-nowrap rounded-lg px-3 py-2 text-center" style={{ background: PAGE1.surface, border: `1px solid ${PAGE1.line}` }}>
      <div className="text-[11px] font-semibold" style={{ color: PAGE1.ink }}>{label}</div>
      <div className="text-[10px]" style={{ color: PAGE1.muted }}>{sub}</div>
    </div>
  );
}

function ConnectorLine({ pulseKey, delay, vertical, className }: { pulseKey: number; delay: number; vertical?: boolean; className?: string }) {
  return (
    <div className={`relative ${vertical ? 'h-7 w-px' : 'mx-3 h-px flex-1'} ${className ?? ''}`} style={{ background: PAGE1.line }}>
      <AnimatePresence>
        {pulseKey > 0 && (
          <motion.span
            key={pulseKey}
            className="absolute h-1.5 w-1.5 rounded-full"
            style={vertical ? { left: '50%', marginLeft: -3, top: 0 } : { top: '50%', marginTop: -3, left: 0 }}
            initial={vertical ? { y: 0, opacity: 0 } : { x: 0, opacity: 0 }}
            animate={vertical ? { y: '100%', opacity: [0, 1, 1, 0] } : { x: '100%', opacity: [0, 1, 1, 0] }}
            transition={{ duration: 0.45, ease: 'linear', delay, times: [0, 0.15, 0.85, 1] }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

function ArchitectureStrip({ pulseKey }: { pulseKey: number }) {
  return (
    <div className="relative mt-10 hidden w-full flex-col items-center md:flex">
      <div className="mb-4 text-center text-[11px] font-semibold uppercase tracking-wide" style={{ color: PAGE1.muted }}>How it works</div>
      <div className="flex w-full max-w-2xl items-center justify-between">
        <ArchNode label="Maya's browser" sub="Next.js" />
        <ConnectorLine pulseKey={pulseKey} delay={0} />
        <ArchNode label="Server" sub="Express + Socket.IO" />
        <ConnectorLine pulseKey={pulseKey} delay={0.5} />
        <ArchNode label="Jordan's browser" sub="Next.js" />
      </div>
      <ConnectorLine pulseKey={pulseKey} delay={0.45} vertical />
      <ArchNode label="PostgreSQL" sub="Prisma" />
    </div>
  );
}

function ArchitectureStripMobile({ pulseKey }: { pulseKey: number }) {
  return (
    <div className="mx-auto mt-10 flex max-w-[220px] flex-col items-center md:hidden">
      <div className="mb-4 text-center text-[11px] font-semibold uppercase tracking-wide" style={{ color: PAGE1.muted }}>How it works</div>
      <ArchNode label="Maya's browser" sub="Next.js" />
      <ConnectorLine pulseKey={pulseKey} delay={0} vertical />
      <div className="flex items-center gap-3">
        <ArchNode label="Server" sub="Express + Socket.IO" />
        <div className="flex flex-col items-center gap-0">
          <ConnectorLine pulseKey={pulseKey} delay={0.45} />
          <ArchNode label="PostgreSQL" sub="Prisma" />
        </div>
      </div>
      <ConnectorLine pulseKey={pulseKey} delay={0.5} vertical />
      <ArchNode label="Jordan's browser" sub="Next.js" />
    </div>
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
  const [flashCardId, setFlashCardId] = useState<string | null>(null);
  const [syncPulse, setSyncPulse] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [jordanEditedC2, setJordanEditedC2] = useState(false);
  const [jordanTyping, setJordanTyping] = useState(false);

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

  // Automatic demo: a ping-pong move every LOOP_SECONDS, forever. Off
  // entirely under reduced motion ("no automatic demo") and before the
  // entrance's own loop-active moment (unchanged timing, see Section01Real).
  useEffect(() => {
    if (instant || !loopActive) return;
    const tick = () => {
      setMayaColumns(prev => {
        const move = nextScriptedMove(prev);
        if (!move) return prev;
        syncToJordan(move.cardId, move.from, move.to);
        return moveCardInColumns(prev, move.cardId, move.from, move.to);
      });
    };
    const interval = setInterval(tick, LOOP_SECONDS * 1000);
    return () => clearInterval(interval);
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

  const jordanTitleOverrides = jordanEditedC2 ? { c2: 'Refactor auth middleware v2' } : undefined;

  const subDelay = instant ? 0 : 0.7;
  const pillDelay = instant ? 0 : (desktop ? 2.5 : 1.0);

  // Mobile/reduced-motion fallback: windows just fade up as one block, no
  // 3D stand-up, no card cascade, no cursor fly-in curve.
  const windowFadeUp = (delay: number) => (instant
    ? undefined
    : { initial: { opacity: 0, y: 16 }, animate: started ? { opacity: 1, y: 0 } : undefined, transition: { duration: 0.45, ease: EASE, delay } });

  // The 4 floating pieces' own subtle parallax - each a different speed
  // from the (static, post-entrance) windows, scoped to this section only
  // (not the page-wide scrollY used by the entrance trigger above).
  const gridRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress: gridProgress } = useScroll({ target: gridRef, offset: ['start end', 'end start'] });
  const pieceY1 = useTransform(gridProgress, [0, 1], [-14, 14]);
  const pieceY2 = useTransform(gridProgress, [0, 1], [18, -18]);
  const pieceY3 = useTransform(gridProgress, [0, 1], [-22, 22]);
  const pieceY4 = useTransform(gridProgress, [0, 1], [26, -26]);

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

      <div ref={gridRef} className="relative mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 md:gap-8" style={{ perspective: desktop ? 1200 : undefined }}>
        <motion.div className="relative" {...(desktop ? {} : windowFadeUp(0.2))}>
          <BrowserWindow name="Maya" initials="M" standUp={desktop ? { delay: 0.5, started, instant } : undefined}>
            <BoardColumns
              columns={mayaColumns}
              boardName="maya"
              cascade={desktop ? started : true}
              cascadeDelay={1.2}
              instant={!desktop || instant}
            />
          </BrowserWindow>
          <AmbientCursor name="Maya" color={PAGE1.amber} active={loopActive && !instant} entranceDelay={desktop && !instant ? 1.8 : undefined} path={[
            { x: 0, y: 0 }, { x: 8, y: -4 }, { x: 40, y: 30 }, { x: 40, y: 30 }, { x: 10, y: 6 }, { x: 0, y: 0 },
          ]} />
        </motion.div>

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

        <FloatingPiece corner="tl" parallaxY={pieceY1} delay={instant ? 0 : 1.0} started={started} instant={instant}>
          <CommandChipPiece />
        </FloatingPiece>
        <FloatingPiece corner="tr" parallaxY={pieceY2} delay={instant ? 0 : 1.1} started={started} instant={instant}>
          <AssignNotificationPiece />
        </FloatingPiece>
        <FloatingPiece corner="bl" parallaxY={pieceY3} delay={instant ? 0 : 1.2} started={started} instant={instant}>
          <PriorityDropdownPiece />
        </FloatingPiece>
        <FloatingPiece corner="br" parallaxY={pieceY4} delay={instant ? 0 : 1.3} started={started} instant={instant}>
          <CommentBubblePiece />
        </FloatingPiece>
      </div>

      <ArchitectureStrip pulseKey={syncPulse} />
      <ArchitectureStripMobile pulseKey={syncPulse} />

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

export default function RealtimeDive({ children }: { children: React.ReactNode }) {
  if (!isValidElement(children)) return <>{children}</>;
  return (
    <>
      <HeroLightsOut>{children}</HeroLightsOut>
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
