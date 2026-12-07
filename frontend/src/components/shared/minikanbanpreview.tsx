'use client';

import { useEffect, useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';

interface PreviewCard {
  id: string;
  title: string;
  column: 0 | 1 | 2;
}

const COLUMNS = [
  { name: 'To Do', dot: '#d9c6f0' },
  { name: 'In Progress', dot: '#f6dd84' },
  { name: 'Done', dot: '#b9e6cb' },
];

const INITIAL_CARDS: PreviewCard[] = [
  { id: 'c1', title: 'Design review', column: 0 },
  { id: 'c2', title: 'API integration', column: 0 },
  { id: 'c3', title: 'Fix nav overflow', column: 1 },
  { id: 'c4', title: 'Write release notes', column: 2 },
];

/* A small, continuously-looping preview of the real Kanban board -
   cards drift one column to the right every few seconds, wrapping back
   to the start, so the laptop screen shows actual product motion
   instead of decorative text. */
export default function MiniKanbanPreview() {
  const [cards, setCards] = useState(INITIAL_CARDS);
  const shouldReduceMotion = useReducedMotion();

  useEffect(() => {
    if (shouldReduceMotion) return;
    const interval = setInterval(() => {
      setCards(prev => {
        const movable = prev.filter(c => c.column < 2);
        if (movable.length === 0) return INITIAL_CARDS;
        const target = movable[Math.floor(Math.random() * movable.length)];
        return prev.map(c => (c.id === target.id ? { ...c, column: (c.column + 1) as 0 | 1 | 2 } : c));
      });
    }, 2600);
    return () => clearInterval(interval);
  }, [shouldReduceMotion]);

  return (
    <div className="grid h-full w-full grid-cols-3 gap-[3%] p-[4%]">
      {COLUMNS.map((col, colIndex) => (
        <div key={col.name} className="flex min-w-0 flex-col gap-[6%]">
          <div className="flex items-center gap-1">
            <span className="h-[5px] w-[5px] rounded-full" style={{ backgroundColor: col.dot }} />
            <span className="truncate text-[6px] font-bold text-slate-300">{col.name}</span>
          </div>
          <div className="flex flex-col gap-[5%]">
            <AnimatePresence>
              {cards.filter(c => c.column === colIndex).map(card => (
                <motion.div
                  key={card.id}
                  layout
                  initial={{ opacity: 0, scale: 0.85 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.85 }}
                  transition={{ type: 'spring', stiffness: 300, damping: 26 }}
                  className="rounded-[3px] border border-amber-500/20 bg-slate-800/60 p-[5%]"
                >
                  <div className="truncate text-[5.5px] font-medium text-slate-200">{card.title}</div>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        </div>
      ))}
    </div>
  );
}
