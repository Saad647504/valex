'use client';

import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { LayoutGrid, Search } from 'lucide-react';
import { THEME } from './theme';

interface CardData {
  id: string;
  title: string;
  priority: 'high' | 'medium' | 'low';
  assignee: string;
  due: string;
  col: 0 | 1 | 2;
}

const COLUMNS = [
  { name: 'To Do', dot: THEME.pastel.lavender },
  { name: 'In Progress', dot: THEME.pastel.yellow },
  { name: 'Done', dot: THEME.pastel.mint },
];

const PROJECTS = [
  { name: 'Product Launch', count: 9, active: true },
  { name: 'Marketing Site', count: 3, active: false },
  { name: 'Mobile App', count: 5, active: false },
];

const AVATAR_COLORS: Record<string, string> = { AM: THEME.pastel.peach, JD: THEME.pastel.mint, SK: THEME.pastel.lavender };
const AVATAR_INK: Record<string, string> = { AM: THEME.pastelInk.peach, JD: THEME.pastelInk.mint, SK: THEME.pastelInk.lavender };
// One pastel label pill per card, in place of a semantic red/orange/green
// priority color - keeps the board reading as calm/editorial rather than
// alarm-coded.
const PRIORITY_PASTEL_BG: Record<string, string> = { high: THEME.pastel.peach, medium: THEME.pastel.yellow, low: THEME.pastel.mint };
const PRIORITY_PASTEL_INK: Record<string, string> = { high: THEME.pastelInk.peach, medium: THEME.pastelInk.yellow, low: THEME.pastelInk.mint };

// 3 columns, 3 cards max, always - the dragged card moves from In Progress
// (3) to Done (2), so Done briefly holds 3 and In Progress drops to 2,
// never exceeding the 3-card cap in either direction.
const INITIAL: CardData[] = [
  { id: 'c1', title: 'Design onboarding flow', priority: 'medium', assignee: 'AM', due: 'Oct 12', col: 0 },
  { id: 'c2', title: 'Write release notes', priority: 'low', assignee: 'JD', due: 'Oct 14', col: 0 },
  { id: 'c3', title: 'Set up analytics', priority: 'medium', assignee: 'SK', due: 'Oct 16', col: 0 },
  { id: 'c4', title: 'Fix mobile nav overflow', priority: 'high', assignee: 'SK', due: 'Oct 9', col: 1 },
  { id: 'c5', title: 'Refactor auth middleware', priority: 'medium', assignee: 'JD', due: 'Oct 11', col: 1 },
  { id: 'c6', title: 'Update onboarding copy', priority: 'low', assignee: 'AM', due: 'Oct 13', col: 1 },
  { id: 'c7', title: 'Ship v1.2', priority: 'medium', assignee: 'AM', due: 'Oct 8', col: 2 },
  { id: 'c8', title: 'Fix Safari layout bug', priority: 'high', assignee: 'SK', due: 'Oct 7', col: 2 },
];

// Travels only the board's own top padding strip (well above the header
// row, which itself sits below the board's own py-6 padding) - the only
// band of the board that's guaranteed clear at every column width, so it
// can never cross over a card's own text.
const TEAMMATE_PATH = [
  { left: 16, top: 0 },
  { left: 660, top: 5 },
  { left: 340, top: -2 },
  { left: 16, top: 0 },
];

/* Simulated drag: a fake cursor glides from the "Fix mobile nav overflow"
   card in Doing over to Done, the card follows it, then a teammate avatar
   pulses a "Synced" pill - standing in for a real live-collaboration
   moment without actually wiring up the drag-and-drop or socket layer
   inside this decorative preview. A second, independent cursor with a name
   tag drifts around the board's own empty margins the whole time, to
   suggest a teammate is also looking at it live without ever once passing
   over a card's own text. */
export default function KanbanScreen({ active }: { active: boolean }) {
  const [cards, setCards] = useState(INITIAL);
  const [cursorPos, setCursorPos] = useState({ x: 380, y: 160 });
  const [showCursor, setShowCursor] = useState(false);
  const [justSynced, setJustSynced] = useState(false);

  useEffect(() => {
    if (!active) {
      setCards(INITIAL);
      setShowCursor(false);
      setJustSynced(false);
      return;
    }
    const t1 = setTimeout(() => setShowCursor(true), 700);
    const t2 = setTimeout(() => setCursorPos({ x: 700, y: 390 }), 1400);
    const t3 = setTimeout(() => {
      setCards(prev => prev.map(c => (c.id === 'c4' ? { ...c, col: 2 } : c)));
    }, 1900);
    const t4 = setTimeout(() => setShowCursor(false), 2200);
    const t5 = setTimeout(() => setJustSynced(true), 2300);
    const t6 = setTimeout(() => setJustSynced(false), 3100);
    return () => [t1, t2, t3, t4, t5, t6].forEach(clearTimeout);
  }, [active]);

  return (
    <div className="flex h-full w-full flex-col" style={{ background: THEME.bg, fontFamily: 'Inter, system-ui, sans-serif' }}>
      <div className="relative flex flex-1 overflow-hidden">
        {/* Sidebar */}
        <div className="flex h-full w-[190px] flex-shrink-0 flex-col px-5 py-6" style={{ background: THEME.surfaceAlt, borderRight: `1px solid ${THEME.line}` }}>
          <div className="mb-6 flex items-center gap-2 rounded-lg px-2.5 py-2 text-[18px] font-semibold" style={{ background: THEME.amberSoft, color: THEME.amber }}>
            <LayoutGrid size={18} /> Projects
          </div>
          <div className="space-y-1.5">
            {PROJECTS.map(p => (
              <div
                key={p.name}
                className="flex items-center justify-between rounded-lg px-2.5 py-2 text-[17px]"
                style={p.active ? { background: THEME.pastel.yellow, color: THEME.pastelInk.yellow, fontWeight: 600 } : { color: THEME.muted }}
              >
                <span className="truncate">{p.name}</span>
                <span
                  className="flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[12px] font-bold"
                  style={p.active ? { background: 'rgba(0,0,0,0.08)', color: THEME.pastelInk.yellow } : { background: THEME.line, color: THEME.muted }}
                >
                  {p.count}
                </span>
              </div>
            ))}
          </div>

          <div className="mt-7 px-2.5 text-[14px] font-semibold uppercase tracking-wide" style={{ color: THEME.muted }}>Team</div>
          <div className="mt-2.5 flex items-center px-2.5">
            {['AM', 'JD', 'SK'].map((initials, i) => (
              <span
                key={initials}
                className="flex h-8 w-8 items-center justify-center rounded-full text-[11px] font-bold"
                style={{ background: AVATAR_COLORS[initials], color: AVATAR_INK[initials], marginLeft: i === 0 ? 0 : -8, border: `2px solid ${THEME.surfaceAlt}` }}
              >
                {initials}
              </span>
            ))}
          </div>

          <div className="mt-auto flex items-center gap-2 rounded-lg px-2.5 py-2 text-[17px]" style={{ color: THEME.muted }}>
            <Search size={17} /> Search
          </div>
        </div>

        {/* Board */}
        <div className="relative min-w-0 flex-1 px-8 pb-6 pt-11">
          <div className="mb-5 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="text-[25px] font-extrabold tracking-tight" style={{ color: THEME.ink }}>Product Launch</div>
              <div className="flex items-center">
                {['AM', 'JD', 'SK'].map((initials, i) => (
                  <span
                    key={initials}
                    className="flex h-8 w-8 items-center justify-center rounded-full text-[11px] font-bold"
                    style={{ background: AVATAR_COLORS[initials], color: AVATAR_INK[initials], marginLeft: i === 0 ? 0 : -9, border: `2px solid ${THEME.bg}` }}
                  >
                    {initials}
                  </span>
                ))}
              </div>
            </div>
            {/* Synced pill - a persistent fixture of the header (real-time
                collaboration is always-on), not a one-off toast - it just
                bumps slightly the instant a change actually lands. */}
            <motion.div
              animate={{ scale: justSynced ? [1, 1.06, 1] : 1 }}
              transition={{ duration: 0.4 }}
              className="flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[14px] font-semibold"
              style={{ background: THEME.surface, border: `1px solid ${THEME.line}`, color: THEME.ink }}
            >
              <span className="relative flex h-2 w-2">
                <motion.span
                  className="absolute inline-flex h-full w-full rounded-full"
                  style={{ background: THEME.priority.low }}
                  animate={{ scale: [1, 1.8, 1], opacity: [0.8, 0, 0.8] }}
                  transition={{ duration: 1.6, repeat: Infinity }}
                />
                <span className="relative inline-flex h-2 w-2 rounded-full" style={{ background: THEME.priority.low }} />
              </span>
              Synced
            </motion.div>
          </div>

          <div className="flex gap-6">
            {COLUMNS.map((col, colIndex) => (
              <div key={col.name} className="min-w-0 flex-1">
                <div className="mb-3 flex items-center gap-2">
                  <span className="h-3 w-3 flex-shrink-0 rounded-sm" style={{ background: col.dot }} />
                  <span className="truncate text-[18px] font-semibold" style={{ color: THEME.ink }}>{col.name}</span>
                  <span className="flex-shrink-0 text-[15px]" style={{ color: THEME.muted }}>{cards.filter(c => c.col === colIndex).length}</span>
                </div>
                <div className="space-y-3">
                  <AnimatePresence>
                    {cards.filter(c => c.col === colIndex).map(card => (
                      <motion.div
                        key={card.id}
                        initial={{ opacity: 0, scale: 0.9 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.9 }}
                        transition={{ type: 'spring', stiffness: 260, damping: 24 }}
                        className="min-w-0 p-4"
                        style={{ background: THEME.surface, border: `1px solid ${THEME.line}`, borderRadius: 8, boxShadow: '0 2px 6px rgba(26,26,26,0.06)' }}
                      >
                        <div className="mb-3 truncate text-[18px] font-semibold" style={{ color: THEME.ink }}>{card.title}</div>
                        <div className="flex min-w-0 items-center justify-between gap-1.5">
                          <span
                            className="flex-shrink-0 rounded-full px-2.5 py-1 text-[12px] font-semibold capitalize"
                            style={{ background: PRIORITY_PASTEL_BG[card.priority], color: PRIORITY_PASTEL_INK[card.priority] }}
                          >
                            {card.priority}
                          </span>
                          <div className="flex min-w-0 flex-shrink items-center gap-2">
                            <span className="truncate text-[12px]" style={{ color: THEME.muted }}>{card.due}</span>
                            <span
                              className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full text-[11px] font-bold"
                              style={{ background: AVATAR_COLORS[card.assignee], color: AVATAR_INK[card.assignee] }}
                            >
                              {card.assignee}
                            </span>
                          </div>
                        </div>
                      </motion.div>
                    ))}
                  </AnimatePresence>
                </div>
              </div>
            ))}
          </div>

          {/* Fake drag cursor (me) - the only cursor that ever touches a
              card, and only while actually dragging it. */}
          <AnimatePresence>
            {showCursor && (
              <motion.div
                className="pointer-events-none absolute z-10"
                initial={{ left: 380, top: 160 }}
                animate={{ left: cursorPos.x, top: cursorPos.y }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.9, ease: [0.3, 0.7, 0.4, 1] }}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                  <path d="M4 2L20 12L12 13L9 20L4 2Z" fill={THEME.ink} stroke={THEME.surface} strokeWidth="1.5" strokeLinejoin="round" />
                </svg>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Teammate's cursor - drifts the board's own empty margins the
              whole time, never the column interior, so it never sits on
              top of a card's own text. */}
          {active && (
            <motion.div
              className="pointer-events-none absolute z-10"
              initial={TEAMMATE_PATH[0]}
              animate={{ left: TEAMMATE_PATH.map(p => p.left), top: TEAMMATE_PATH.map(p => p.top) }}
              transition={{ duration: 9, repeat: Infinity, ease: 'easeInOut' }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                <path d="M4 2L20 12L12 13L9 20L4 2Z" fill="#6b8fc9" stroke={THEME.surface} strokeWidth="1.5" strokeLinejoin="round" />
              </svg>
              <span className="absolute left-4 top-3 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: '#6b8fc9', color: '#fff' }}>
                Maya
              </span>
            </motion.div>
          )}
        </div>
      </div>
    </div>
  );
}
