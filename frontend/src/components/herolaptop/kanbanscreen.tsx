'use client';

import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { LayoutGrid, Clock, Search, Users as UsersIcon } from 'lucide-react';

interface CardData {
  id: string;
  title: string;
  priority: 'high' | 'medium' | 'low';
  assignee: string;
  due: string;
  col: 0 | 1 | 2;
}

const PRIORITY_COLOR: Record<string, string> = {
  high: '#e4756b',
  medium: '#f0b65c',
  low: '#7fbf8f',
};

const COLUMNS = [
  { name: 'To Do', dot: '#d9c6f0' },
  { name: 'In Progress', dot: '#f6dd84' },
  { name: 'Done', dot: '#b9e6cb' },
];

const INITIAL: CardData[] = [
  { id: 'c1', title: 'Design onboarding flow', priority: 'medium', assignee: 'AM', due: 'Oct 12', col: 0 },
  { id: 'c2', title: 'Write release notes', priority: 'low', assignee: 'JD', due: 'Oct 14', col: 0 },
  { id: 'c3', title: 'Fix mobile nav overflow', priority: 'high', assignee: 'SK', due: 'Oct 9', col: 1 },
  { id: 'c4', title: 'Ship v1.2', priority: 'medium', assignee: 'AM', due: 'Oct 8', col: 2 },
];

/* Simulated drag: a fake cursor glides from the "Fix mobile nav overflow"
   card in Doing over to Done, the card follows it, then a teammate avatar
   pulses a "Synced" pill - standing in for a real live-collaboration
   moment without actually wiring up the drag-and-drop or socket layer
   inside this decorative preview. */
export default function KanbanScreen({ active }: { active: boolean }) {
  const [cards, setCards] = useState(INITIAL);
  const [cursorPos, setCursorPos] = useState({ x: 560, y: 230 });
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
    const t2 = setTimeout(() => setCursorPos({ x: 1010, y: 560 }), 1400);
    const t3 = setTimeout(() => {
      setCards(prev => prev.map(c => (c.id === 'c3' ? { ...c, col: 2 } : c)));
    }, 1900);
    const t4 = setTimeout(() => setShowCursor(false), 2200);
    const t5 = setTimeout(() => setShowSynced(true), 2400);
    const t6 = setTimeout(() => setShowSynced(false), 3400);
    return () => [t1, t2, t3, t4, t5, t6].forEach(clearTimeout);
  }, [active]);

  return (
    <div className="relative h-full w-full overflow-hidden" style={{ background: '#f5f0e6', fontFamily: 'Inter, system-ui, sans-serif' }}>
      <div className="flex h-full w-full">
        {/* Sidebar */}
        <div className="flex h-full w-[220px] flex-shrink-0 flex-col border-r px-4 py-5" style={{ background: '#fffcf5', borderColor: '#e5dfd3' }}>
          <div className="mb-6 text-lg font-extrabold tracking-tight" style={{ color: '#1a1a1a' }}>VALEX</div>
          <div className="flex items-center gap-2 rounded-md px-3 py-2 text-sm font-semibold" style={{ background: '#f6dd84', color: '#1a1a1a' }}>
            <LayoutGrid size={16} /> Projects
          </div>
          <div className="mt-1 flex items-center gap-2 rounded-md px-3 py-2 text-sm" style={{ color: '#6b6b6b' }}>
            <UsersIcon size={16} /> Team
          </div>
          <div className="mt-1 flex items-center gap-2 rounded-md px-3 py-2 text-sm" style={{ color: '#6b6b6b' }}>
            <Search size={16} /> Search
          </div>
          <div className="mt-8 px-3 text-[11px] font-semibold uppercase tracking-wide" style={{ color: '#6b6b6b' }}>Your projects</div>
          <div className="mt-2 rounded-md px-3 py-2 text-sm font-medium" style={{ background: '#f5f0e6', color: '#1a1a1a' }}>Product Launch</div>
        </div>

        {/* Board */}
        <div className="relative flex-1 px-10 py-8">
          <div className="mb-6 flex items-center justify-between">
            <div className="text-2xl font-extrabold tracking-tight" style={{ color: '#1a1a1a' }}>Product Launch</div>
            <AnimatePresence>
              {showSynced && (
                <motion.div
                  initial={{ opacity: 0, y: -6, scale: 0.95 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6 }}
                  className="flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold"
                  style={{ borderColor: '#e5dfd3', background: '#fffcf5', color: '#1a1a1a' }}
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

          <div className="grid grid-cols-3 gap-6">
            {COLUMNS.map((col, colIndex) => (
              <div key={col.name}>
                <div className="mb-3 flex items-center gap-2">
                  <span className="h-3 w-3 rounded-sm" style={{ background: col.dot }} />
                  <span className="text-sm font-semibold" style={{ color: '#1a1a1a' }}>{col.name}</span>
                  <span className="text-xs" style={{ color: '#6b6b6b' }}>{cards.filter(c => c.col === colIndex).length}</span>
                </div>
                <div className="space-y-3">
                  <AnimatePresence>
                    {cards.filter(c => c.col === colIndex).map(card => (
                      <motion.div
                        key={card.id}
                        layout
                        layoutId={card.id}
                        initial={{ opacity: 0, scale: 0.9 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{ type: 'spring', stiffness: 260, damping: 24 }}
                        className="rounded-lg border p-3 shadow-sm"
                        style={{ background: '#fffcf5', borderColor: '#e5dfd3' }}
                      >
                        <div className="mb-2 text-sm font-medium" style={{ color: '#1a1a1a' }}>{card.title}</div>
                        <div className="flex items-center justify-between">
                          <span
                            className="rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize"
                            style={{ background: `${PRIORITY_COLOR[card.priority]}26`, color: PRIORITY_COLOR[card.priority] }}
                          >
                            {card.priority}
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="text-[11px]" style={{ color: '#6b6b6b' }}>{card.due}</span>
                            <span
                              className="flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold text-white"
                              style={{ background: '#1a1a1a' }}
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

          {/* Fake drag cursor */}
          <AnimatePresence>
            {showCursor && (
              <motion.div
                className="pointer-events-none absolute z-10"
                initial={{ left: 560, top: 230 }}
                animate={{ left: cursorPos.x, top: cursorPos.y }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.9, ease: [0.3, 0.7, 0.4, 1] }}
              >
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
                  <path d="M4 2L20 12L12 13L9 20L4 2Z" fill="#1a1a1a" stroke="#fffcf5" strokeWidth="1.5" strokeLinejoin="round" />
                </svg>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
