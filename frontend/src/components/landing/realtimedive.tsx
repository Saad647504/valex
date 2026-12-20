'use client';

import { isValidElement, useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence, useScroll, useTransform, useSpring, useReducedMotion, useMotionValueEvent } from 'framer-motion';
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

// Priority dropdown - a tiny automatic flourish anchored to one card's own
// priority pill (via the pill's own relative wrapper below), not a free-
// floating piece. Shows the 3 options with "high" already marked selected,
// then closes - purely decorative, never writes back to the card's actual
// priority.
function PriorityDropdown() {
  const order: Array<'low' | 'medium' | 'high'> = ['low', 'medium', 'high'];
  return (
    <motion.div
      className="absolute left-0 top-full z-40 mt-2 overflow-hidden rounded-lg py-1"
      style={{ width: 92, background: THEME.bg, border: `1px solid ${THEME.line}`, boxShadow: '0 10px 24px rgba(0,0,0,0.3)' }}
      initial={{ opacity: 0, y: -4, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -4, scale: 0.97 }}
      transition={{ duration: 0.2, ease: EASE }}
    >
      {order.map(p => {
        const selected = p === 'high';
        return (
          <div
            key={p}
            className="flex items-center justify-between px-2 py-1 text-[10px] font-semibold capitalize"
            style={{ background: selected ? PRIORITY_PASTEL_BG[p] : 'transparent', color: selected ? PRIORITY_PASTEL_INK[p] : THEME.muted }}
          >
            {p}
            {selected && <Check size={10} />}
          </div>
        );
      })}
    </motion.div>
  );
}

// Comment thread popover - anchored to one card's own comment icon (via the
// icon's own relative wrapper below), not a free-floating piece. Shows
// briefly as part of the automatic loop.
function CommentPopover() {
  return (
    <motion.div
      className="absolute bottom-full right-0 z-30 mb-2 flex max-w-[150px] items-start gap-1.5 rounded-lg px-2.5 py-2 text-left"
      style={{ background: THEME.bg, border: `1px solid ${THEME.line}`, boxShadow: '0 10px 24px rgba(0,0,0,0.3)' }}
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 4 }}
      transition={{ duration: 0.2, ease: EASE }}
    >
      <Avatar initials="J" size={16} />
      <div className="text-[10px] leading-snug" style={{ color: THEME.ink }}>
        <span className="font-semibold">Jordan:</span> looks good, ship it
      </div>
    </motion.div>
  );
}

function MiniCard({
  card,
  style,
  titleOverride,
  typing,
  priorityDropdownOpen,
  commentPopoverOpen,
}: {
  card: CardData;
  style?: React.CSSProperties;
  titleOverride?: string;
  typing?: boolean;
  priorityDropdownOpen?: boolean;
  commentPopoverOpen?: boolean;
}) {
  const label = LABEL_PASTEL[card.label];

  const priorityRow = (
    <div className="mt-1.5 flex items-center gap-1">
      <span className="relative rounded-full px-1.5 py-0.5 text-[9px] font-bold capitalize" style={{ background: PRIORITY_PASTEL_BG[card.priority], color: PRIORITY_PASTEL_INK[card.priority] }}>
        {card.priority}
        <AnimatePresence>{priorityDropdownOpen && <PriorityDropdown />}</AnimatePresence>
      </span>
      <span className="rounded-full px-1.5 py-0.5 text-[9px] font-semibold capitalize" style={{ background: label.bg, color: label.ink }}>
        {card.label}
      </span>
    </div>
  );
  const metaRow = (
    <div className="mt-1.5 flex items-center justify-between">
      <span className="text-[10px]" style={{ color: THEME.muted }}>{card.due}</span>
      <div className="flex items-center gap-2">
        <span className="relative flex items-center gap-0.5 text-[10px]" style={{ color: THEME.muted }}>
          <MessageSquare size={10} />
          {card.comments}
          <AnimatePresence>{commentPopoverOpen && <CommentPopover />}</AnimatePresence>
        </span>
        <Avatar initials={card.assignee} size={16} />
      </div>
    </div>
  );

  // Card 'c1' renders its priority row LAST (after the due-date/comments
  // row) - it's the one card the priority-dropdown demo opens on, and the
  // dropdown is anchored just below that row. Putting the row last means
  // "just below it" lands past the card's own bottom edge, in the
  // column's own empty space, instead of over the due-date row that would
  // otherwise sit directly beneath it.
  const prioritySectionLast = card.id === 'c1';

  return (
    <div
      className="rounded-[8px] p-2.5"
      style={{ background: THEME.surface, border: `1px solid ${THEME.line}`, boxShadow: '0 1px 3px rgba(26,26,26,0.05)', ...style }}
    >
      <div className="text-[12px] font-semibold leading-snug" style={{ color: THEME.ink }}>
        {titleOverride ?? card.title}
        {typing && <TypingCursor />}
      </div>
      {prioritySectionLast ? (
        <>
          {metaRow}
          {priorityRow}
        </>
      ) : (
        <>
          {priorityRow}
          {metaRow}
        </>
      )}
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
  priorityDropdownCardId,
  commentPopoverCardId,
}: {
  columns: Record<string, string[]>;
  boardName: 'maya' | 'jordan';
  cascade?: boolean;
  cascadeDelay?: number;
  instant?: boolean;
  titleOverrides?: Record<string, string>;
  typingCardId?: string | null;
  flashCardId?: string | null;
  priorityDropdownCardId?: string | null;
  commentPopoverCardId?: string | null;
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
                      <MiniCard
                        card={card}
                        titleOverride={titleOverrides?.[id]}
                        typing={typingCardId === id}
                        priorityDropdownOpen={priorityDropdownCardId === id}
                        commentPopoverOpen={commentPopoverCardId === id}
                      />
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

// The ⌘K search field - lives in Maya's own window toolbar, between the
// traffic lights and the title pill, not as a piece floating over the
// window's edge.
function ToolbarSearch() {
  return (
    <div className="flex flex-shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1" style={{ background: THEME.surface, border: `1px solid ${THEME.line}` }}>
      <Search size={10} style={{ color: THEME.muted }} />
      <span className="text-[10px]" style={{ color: THEME.muted }}>Search tasks…</span>
      <kbd className="rounded-[3px] border px-1 text-[9px] font-bold" style={{ borderColor: THEME.line, color: THEME.muted }}>⌘K</kbd>
    </div>
  );
}

function BrowserWindow({
  name,
  initials,
  standUp,
  toolbarAccessory,
  children,
}: {
  name: string;
  initials: string;
  /* undefined (mobile/reduced-motion) -> whole window just fades up as one
     block; set -> the window performs the 3D stand-up spring on its own. */
  standUp?: { delay: number; started: boolean; instant: boolean };
  /* Extra chrome rendered between the traffic lights and the title pill -
     e.g. Maya's search field. Kept out of the title pill itself so it
     never overlaps it. */
  toolbarAccessory?: React.ReactNode;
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
        {toolbarAccessory && <div className="ml-1.5">{toolbarAccessory}</div>}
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

// The empty leftover strip at the bottom of a column that only holds one
// card - CSS grid stretches every column in BoardColumns' single row to
// match the tallest one, so a 1-card column always has real empty space
// below its card, reserved but otherwise unused. That's the one place in
// either board guaranteed not to sit under any title/text, so it's the
// only place the ambient cursor (and its name tag) is allowed to wander.
interface EmptyZone { left: number; top: number; width: number; height: number }

function measureEmptyZone(wrapEl: HTMLElement, boardName: 'maya' | 'jordan', columnName: string): EmptyZone | null {
  const wrapRect = wrapEl.getBoundingClientRect();
  const col = wrapEl.querySelector(`[data-column="${columnName}"][data-board="${boardName}"]`);
  if (!col) return null;
  const colRect = col.getBoundingClientRect();
  const cards = col.querySelectorAll('[data-card-id]');
  const lastCard = cards[cards.length - 1];
  const emptyTop = lastCard ? lastCard.getBoundingClientRect().bottom : colRect.top;
  const PAD = 8; // the column's own p-2
  const width = colRect.width - PAD * 2;
  const height = colRect.bottom - emptyTop;
  if (width <= 0 || height <= 0) return null;
  return { left: colRect.left - wrapRect.left + PAD, top: emptyTop - wrapRect.top, width, height };
}

// Scales path's own relative x/y offsets down (never up) so the cursor +
// its name tag never travels far enough from the zone's own center/top to
// exit the zone's bounds - conservative fixed margins for the tag's own
// rendered size rather than measuring it, since "Maya"/"Jordan" are both
// short, similarly-sized pills.
const CURSOR_TAG_HALF_W = 42;
const CURSOR_TAG_H = 22;
const CURSOR_TOP_MARGIN = 6;

function placeCursor(zone: EmptyZone | null, path: { x: number; y: number }[]) {
  if (!zone) return null;
  const rawMaxX = Math.max(...path.map(p => Math.abs(p.x)), 1);
  const rawMaxY = Math.max(...path.map(p => Math.abs(p.y)), 1);
  const maxDX = Math.max(0, zone.width / 2 - CURSOR_TAG_HALF_W);
  const maxDY = Math.max(0, zone.height - CURSOR_TAG_H - CURSOR_TOP_MARGIN);
  const scale = Math.min(1, maxDX / rawMaxX, maxDY / rawMaxY);
  return {
    left: zone.left + zone.width / 2,
    top: zone.top + CURSOR_TOP_MARGIN,
    path: path.map(p => ({ x: p.x * scale, y: p.y * scale })),
  };
}

// `appear` gates the one-time fly-in entrance (and keeps the cursor fully
// invisible before it) - true only once its own window has stood up AND
// its cards have cascaded into place, never on a mount-time timer alone
// (see Section01Content). `zone` is the measured empty space it's allowed
// to wander in; until it's measured the cursor renders nothing at all
// rather than risk showing at a stale/default position over real text.
function AmbientCursor({ name, color, path, offset = 0, zone, flying, appear, active }: { name: string; color: string; path: { x: number; y: number }[]; offset?: number; zone: EmptyZone | null; flying: boolean; appear: boolean; active: boolean }) {
  const placement = placeCursor(zone, path);
  if (!placement) return null;
  const { left, top, path: safePath } = placement;
  return (
    <motion.div
      className="pointer-events-none absolute z-20"
      style={{ left, top }}
      initial={flying ? { opacity: 0, x: -200, y: 30 } : { opacity: appear ? 1 : 0 }}
      animate={flying ? (appear ? { opacity: [0, 1, 1], x: [-200, -30, 0], y: [30, -8, 0] } : { opacity: 0 }) : { opacity: appear ? 1 : 0 }}
      transition={flying ? { duration: 0.7, ease: EASE, times: [0, 0.6, 1] } : { duration: 0.3 }}
    >
      <motion.div
        className="flex items-center gap-1"
        animate={active ? { x: safePath.map(p => p.x), y: safePath.map(p => p.y) } : { x: 0, y: 0 }}
        transition={active ? { duration: LOOP_SECONDS, repeat: Infinity, ease: 'easeInOut', delay: offset } : { duration: 0.3 }}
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
  const [flashCardId, setFlashCardId] = useState<string | null>(null);
  const [syncPulse, setSyncPulse] = useState(0);
  // One toast at a time, bottom-right inside Jordan's window - 'move' is
  // the sync-driven "Maya moved X" message, 'assign' is the independent
  // "Maya assigned you..." notification. Sharing one piece of state is
  // what guarantees only one is ever visible at once.
  const [toast, setToast] = useState<{ text: string; variant: 'move' | 'assign' } | null>(null);
  const [jordanEditedC2, setJordanEditedC2] = useState(false);
  const [jordanTyping, setJordanTyping] = useState(false);
  // Priority dropdown demo - anchored to card 'c1''s own priority pill in
  // Maya's board. Comment popover demo - anchored to card 'c3''s own
  // comment icon in Jordan's board. Both purely cosmetic, part of the loop.
  const [priorityDropdownOpen, setPriorityDropdownOpen] = useState(false);
  const [commentPopoverOpen, setCommentPopoverOpen] = useState(false);

  // Ambient cursors - hidden until their own window has stood up and its
  // cards have cascaded into place (`appear`), and confined to the one
  // column in each board with real empty space below its lone card
  // (`zone`, measured from the live DOM - see measureEmptyZone). Neither
  // is set from mount time; both wait on `started`.
  const mayaWrapRef = useRef<HTMLDivElement>(null);
  const jordanWrapRef = useRef<HTMLDivElement>(null);
  const [mayaZone, setMayaZone] = useState<EmptyZone | null>(null);
  const [jordanZone, setJordanZone] = useState<EmptyZone | null>(null);
  const [mayaAppear, setMayaAppear] = useState(false);
  const [jordanAppear, setJordanAppear] = useState(false);

  useEffect(() => {
    if (!started) { setMayaAppear(false); setJordanAppear(false); return; }
    const remeasure = () => {
      if (mayaWrapRef.current) setMayaZone(measureEmptyZone(mayaWrapRef.current, 'maya', 'To Do'));
      if (jordanWrapRef.current) setJordanZone(measureEmptyZone(jordanWrapRef.current, 'jordan', 'Done'));
    };
    // Desktop's cards cascade in over ~1.8-2s after `started`; mobile/
    // reduced-motion place cards instantly, so there's nothing to wait on.
    const settleDelay = desktop && !instant ? 2000 : 50;
    const t = setTimeout(() => {
      remeasure();
      setMayaAppear(true);
      setJordanAppear(true);
    }, settleDelay);
    window.addEventListener('resize', remeasure);
    return () => { clearTimeout(t); window.removeEventListener('resize', remeasure); };
  }, [started, desktop, instant]);

  const flashTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const toastTimerRef = useRef<ReturnType<typeof setTimeout>>();

  const showToast = useCallback((text: string, variant: 'move' | 'assign', duration: number) => {
    setToast({ text, variant });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), duration);
  }, []);

  const syncToJordan = useCallback((cardId: string, from: string, to: string) => {
    setTimeout(() => {
      setJordanColumns(prev => moveCardInColumns(prev, cardId, from, to));
      setSyncPulse(p => p + 1);
      setFlashCardId(cardId);
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
      flashTimerRef.current = setTimeout(() => setFlashCardId(null), 900);
      const title = CARDS_BY_ID[cardId]?.title ?? '';
      showToast(`Maya moved '${title}'`, 'move', 2000);
    }, SYNC_DELAY_MS);
  }, [showToast]);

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

  // "Maya assigned you..." - the other half of Jordan's one toast slot,
  // independent of the move-sync above (staggered so the two rarely
  // collide; if they do, the later one simply replaces the earlier one -
  // still only ever one toast visible at a time).
  useEffect(() => {
    if (instant || !loopActive) return;
    const interval = setInterval(() => showToast("Maya assigned you 'Fix Safari layout'", 'assign', 2400), 9000);
    return () => clearInterval(interval);
  }, [instant, loopActive, showToast]);

  // Priority dropdown - opens from card 'c1''s own pill in Maya's board,
  // shows "High" selected, closes. Off under reduced motion.
  useEffect(() => {
    if (instant || !loopActive) return;
    let cancelled = false;
    const run = () => {
      if (cancelled) return;
      setPriorityDropdownOpen(true);
      setTimeout(() => { if (!cancelled) setPriorityDropdownOpen(false); }, 1400);
    };
    const kickoff = setTimeout(run, 3000);
    const interval = setInterval(run, 9000);
    return () => { cancelled = true; clearTimeout(kickoff); clearInterval(interval); };
  }, [instant, loopActive]);

  // Comment thread popover - appears briefly on card 'c3''s own comment
  // icon in Jordan's board. Off under reduced motion.
  useEffect(() => {
    if (instant || !loopActive) return;
    let cancelled = false;
    const run = () => {
      if (cancelled) return;
      setCommentPopoverOpen(true);
      setTimeout(() => { if (!cancelled) setCommentPopoverOpen(false); }, 1800);
    };
    const kickoff = setTimeout(run, 5500);
    const interval = setInterval(run, 11000);
    return () => { cancelled = true; clearTimeout(kickoff); clearInterval(interval); };
  }, [instant, loopActive]);

  const jordanTitleOverrides = jordanEditedC2 ? { c2: 'Refactor auth middleware v2' } : undefined;

  const subDelay = instant ? 0 : 0.7;
  const pillDelay = instant ? 0 : (desktop ? 2.5 : 1.0);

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
        <motion.div ref={mayaWrapRef} className="relative" {...(desktop ? {} : windowFadeUp(0.2))}>
          <BrowserWindow name="Maya" initials="M" standUp={desktop ? { delay: 0.5, started, instant } : undefined} toolbarAccessory={<ToolbarSearch />}>
            <BoardColumns
              columns={mayaColumns}
              boardName="maya"
              cascade={desktop ? started : true}
              cascadeDelay={1.2}
              instant={!desktop || instant}
              priorityDropdownCardId={priorityDropdownOpen ? 'c1' : null}
            />
          </BrowserWindow>
          <AmbientCursor name="Maya" color={PAGE1.amber} active={loopActive && !instant} zone={mayaZone} flying={desktop && !instant} appear={mayaAppear} path={[
            { x: 0, y: 0 }, { x: 8, y: -4 }, { x: 40, y: 30 }, { x: 40, y: 30 }, { x: 10, y: 6 }, { x: 0, y: 0 },
          ]} />
        </motion.div>

        <motion.div ref={jordanWrapRef} className="relative" {...(desktop ? {} : windowFadeUp(0.35))}>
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
              commentPopoverCardId={commentPopoverOpen ? 'c3' : null}
            />
            {/* One toast at a time, bottom-right, inside the window - never
                past its edges, so it never collides with a card's own text. */}
            <AnimatePresence>
              {toast && (
                <motion.div
                  key={toast.variant}
                  className="absolute bottom-3 right-3 z-30 flex max-w-[200px] items-start gap-2 rounded-lg px-3 py-2 text-[11px] font-medium shadow-lg"
                  style={{ background: PAGE1.surface, border: `1px solid ${PAGE1.line}`, color: PAGE1.ink }}
                  initial={{ opacity: 0, x: 24 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 24 }}
                  transition={{ duration: 0.3, ease: EASE }}
                >
                  {toast.variant === 'assign' && (
                    <span className="mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full" style={{ background: PAGE1.amberSoft }}>
                      <Bell size={11} color={PAGE1.amber} />
                    </span>
                  )}
                  <span className="leading-snug">{toast.text}</span>
                </motion.div>
              )}
            </AnimatePresence>
          </BrowserWindow>
          <AmbientCursor name="Jordan" color="#6b8f9e" offset={0.6} active={loopActive && !instant} zone={jordanZone} flying={desktop && !instant} appear={jordanAppear} path={[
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
