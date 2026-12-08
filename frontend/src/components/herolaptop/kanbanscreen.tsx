'use client';

import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { LayoutGrid, Search, Users as UsersIcon, MessageSquare } from 'lucide-react';
import AppChrome from './appchrome';
import { THEME } from './theme';

interface CardData {
  id: string;
  title: string;
  priority: 'high' | 'medium' | 'low';
  assignee: string;
  due: string;
  comments: number;
  col: 0 | 1 | 2;
}

const COLUMNS = [
  { name: 'To Do', dot: '#c9a8f0' },
  { name: 'In Progress', dot: '#e8a855' },
  { name: 'Done', dot: '#7fbf8f' },
];

const PROJECTS = [
  { name: 'Product Launch', count: 10, active: true },
  { name: 'Marketing Site', count: 3, active: false },
  { name: 'Mobile App', count: 5, active: false },
];

const AVATAR_COLORS: Record<string, string> = { AM: '#e8a855', JD: '#7fbf8f', SK: '#8ab4e8' };

const INITIAL: CardData[] = [
  { id: 'c1', title: 'Design onboarding flow', priority: 'medium', assignee: 'AM', due: 'Oct 12', comments: 3, col: 0 },
  { id: 'c2', title: 'Write release notes', priority: 'low', assignee: 'JD', due: 'Oct 14', comments: 1, col: 0 },
  { id: 'c3', title: 'Set up analytics dashboard', priority: 'medium', assignee: 'SK', due: 'Oct 16', comments: 0, col: 0 },
  { id: 'c4', title: 'Research competitor pricing', priority: 'low', assignee: 'AM', due: 'Oct 18', comments: 2, col: 0 },
  { id: 'c5', title: 'Fix mobile nav overflow', priority: 'high', assignee: 'SK', due: 'Oct 9', comments: 5, col: 1 },
  { id: 'c6', title: 'Refactor auth middleware', priority: 'medium', assignee: 'JD', due: 'Oct 11', comments: 2, col: 1 },
  { id: 'c7', title: 'Update onboarding copy', priority: 'low', assignee: 'AM', due: 'Oct 13', comments: 1, col: 1 },
  { id: 'c8', title: 'Ship v1.2', priority: 'medium', assignee: 'AM', due: 'Oct 8', comments: 4, col: 2 },
  { id: 'c9', title: 'Fix Safari layout bug', priority: 'high', assignee: 'SK', due: 'Oct 7', comments: 3, col: 2 },
  { id: 'c10', title: 'Migrate to new API client', priority: 'medium', assignee: 'JD', due: 'Oct 6', comments: 2, col: 2 },
];

const TEAMMATE_PATH = [
  { left: 520, top: 110 },
  { left: 700, top: 260 },
  { left: 560, top: 400 },
  { left: 520, top: 110 },
];

/* Simulated drag: a fake cursor glides from the "Fix mobile nav overflow"
   card in Doing over to Done, the card follows it, then a teammate avatar
   pulses a "Synced" pill - standing in for a real live-collaboration
   moment without actually wiring up the drag-and-drop or socket layer
   inside this decorative preview. A second, independent cursor with a name
   tag drifts around the board the whole time to suggest a teammate is also
   looking at it live. */
export default function KanbanScreen({ active }: { active: boolean }) {
  const [cards, setCards] = useState(INITIAL);
  const [cursorPos, setCursorPos] = useState({ x: 380, y: 160 });
  const [showCursor, setShowCursor] = useState(false);
  const [showSynced, setShowSynced] = useState(false);

  useEffect(() => {
    if (!active) {
      setCards(INITIAL);
      setShowCursor(false);
      setShowSynced(false);
      return;
    }
    const t1 = setTimeout(() => setShowCursor(true), 700);
    const t2 = setTimeout(() => setCursorPos({ x: 700, y: 390 }), 1400);
    const t3 = setTimeout(() => {
      setCards(prev => prev.map(c => (c.id === 'c5' ? { ...c, col: 2 } : c)));
    }, 1900);
    const t4 = setTimeout(() => setShowCursor(false), 2200);
    const t5 = setTimeout(() => setShowSynced(true), 2400);
    const t6 = setTimeout(() => setShowSynced(false), 3400);
    return () => [t1, t2, t3, t4, t5, t6].forEach(clearTimeout);
  }, [active]);

  return (
    <div className="flex h-full w-full flex-col" style={{ background: THEME.bg, fontFamily: 'Inter, system-ui, sans-serif' }}>
      <AppChrome />
      <div className="relative flex flex-1 overflow-hidden">
        {/* Sidebar */}
        <div className="flex h-full w-[176px] flex-shrink-0 flex-col px-4 py-5" style={{ background: THEME.surfaceAlt, borderRight: `1px solid ${THEME.line}` }}>
          <div className="mb-5 flex items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] font-semibold" style={{ background: THEME.amberSoft, color: THEME.amber }}>
            <LayoutGrid size={15} /> Projects
          </div>
          <div className="space-y-1">
            {PROJECTS.map(p => (
              <div
                key={p.name}
                className="flex items-center justify-between rounded-lg px-2.5 py-2 text-[13px]"
                style={p.active ? { background: THEME.surface, color: THEME.ink, fontWeight: 600 } : { color: THEME.muted }}
              >
                <span className="truncate">{p.name}</span>
                <span className="flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold" style={{ background: THEME.line, color: THEME.muted }}>
                  {p.count}
                </span>
              </div>
            ))}
          </div>

          <div className="mt-6 px-2.5 text-[11px] font-semibold uppercase tracking-wide" style={{ color: THEME.muted }}>Team</div>
          <div className="mt-2 flex items-center px-2.5">
            {['AM', 'JD', 'SK'].map((initials, i) => (
              <span
                key={initials}
                className="flex h-6 w-6 items-center justify-center rounded-full text-[9px] font-bold text-black/80"
                style={{ background: AVATAR_COLORS[initials], marginLeft: i === 0 ? 0 : -6, border: `2px solid ${THEME.surfaceAlt}` }}
              >
                {initials}
              </span>
            ))}
            <span className="ml-[-6px] flex h-6 w-6 items-center justify-center rounded-full text-[9px] font-bold" style={{ background: THEME.surface, color: THEME.muted, border: `2px solid ${THEME.surfaceAlt}` }}>
              +2
            </span>
          </div>

          <div className="mt-auto flex items-center gap-2 rounded-lg px-2.5 py-2 text-[13px]" style={{ color: THEME.muted }}>
            <Search size={14} /> Search
          </div>
        </div>

        {/* Board */}
        <div className="relative flex-1 px-7 py-5">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="text-[20px] font-extrabold tracking-tight" style={{ color: THEME.ink }}>Product Launch</div>
              <div className="flex items-center">
                {['AM', 'JD', 'SK'].map((initials, i) => (
                  <span
                    key={initials}
                    className="flex h-6 w-6 items-center justify-center rounded-full text-[9px] font-bold text-black/80"
                    style={{ background: AVATAR_COLORS[initials], marginLeft: i === 0 ? 0 : -7, border: `2px solid ${THEME.bg}` }}
                  >
                    {initials}
                  </span>
                ))}
              </div>
            </div>
            <AnimatePresence>
              {showSynced && (
                <motion.div
                  initial={{ opacity: 0, y: -6, scale: 0.95 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6 }}
                  className="flex items-center gap-2 rounded-full px-3 py-1.5 text-[12px] font-semibold"
                  style={{ background: THEME.surface, border: `1px solid ${THEME.line}`, color: THEME.ink }}
                >
                  <span className="relative flex h-2 w-2">
                    <motion.span
                      className="absolute inline-flex h-full w-full rounded-full"
                      style={{ background: '#7fbf8f' }}
                      animate={{ scale: [1, 1.8, 1], opacity: [0.8, 0, 0.8] }}
                      transition={{ duration: 1.2, repeat: Infinity }}
                    />
                    <span className="relative inline-flex h-2 w-2 rounded-full" style={{ background: '#7fbf8f' }} />
                  </span>
                  Synced
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <div className="flex gap-5">
            {COLUMNS.map((col, colIndex) => (
              <div key={col.name} className="flex-1">
                <div className="mb-2.5 flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ background: col.dot }} />
                  <span className="text-[14px] font-semibold" style={{ color: THEME.ink }}>{col.name}</span>
                  <span className="text-[12px]" style={{ color: THEME.muted }}>{cards.filter(c => c.col === colIndex).length}</span>
                </div>
                <div className="space-y-2.5">
                  <AnimatePresence>
                    {cards.filter(c => c.col === colIndex).map(card => (
                      <motion.div
                        key={card.id}
                        initial={{ opacity: 0, scale: 0.9 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.9 }}
                        transition={{ type: 'spring', stiffness: 260, damping: 24 }}
                        className="rounded-lg p-2.5"
                        style={{ background: THEME.surface, border: `1px solid ${THEME.line}` }}
                      >
                        <div className="mb-2 truncate text-[14px] font-medium" style={{ color: THEME.ink }}>{card.title}</div>
                        <div className="flex items-center justify-between">
                          <span
                            className="rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize"
                            style={{ background: `${THEME.priority[card.priority]}26`, color: THEME.priority[card.priority] }}
                          >
                            {card.priority}
                          </span>
                          <div className="flex items-center gap-2">
                            {card.comments > 0 && (
                              <span className="flex items-center gap-0.5 text-[11px]" style={{ color: THEME.muted }}>
                                <MessageSquare size={11} /> {card.comments}
                              </span>
                            )}
                            <span className="text-[11px]" style={{ color: THEME.muted }}>{card.due}</span>
                            <span
                              className="flex h-5 w-5 items-center justify-center rounded-full text-[9px] font-bold text-black/80"
                              style={{ background: AVATAR_COLORS[card.assignee] }}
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

          {/* Fake drag cursor (me) */}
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
                  <path d="M4 2L20 12L12 13L9 20L4 2Z" fill={THEME.ink} stroke={THEME.bg} strokeWidth="1.5" strokeLinejoin="round" />
                </svg>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Teammate's cursor, drifting around the board the whole time */}
          {active && (
            <motion.div
              className="pointer-events-none absolute z-10"
              initial={TEAMMATE_PATH[0]}
              animate={{ left: TEAMMATE_PATH.map(p => p.left), top: TEAMMATE_PATH.map(p => p.top) }}
              transition={{ duration: 7, repeat: Infinity, ease: 'easeInOut' }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                <path d="M4 2L20 12L12 13L9 20L4 2Z" fill="#8ab4e8" stroke={THEME.bg} strokeWidth="1.5" strokeLinejoin="round" />
              </svg>
              <span className="absolute left-4 top-3 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold" style={{ background: '#8ab4e8', color: '#14202c' }}>
                Maya
              </span>
            </motion.div>
          )}
        </div>
      </div>
    </div>
  );
}
