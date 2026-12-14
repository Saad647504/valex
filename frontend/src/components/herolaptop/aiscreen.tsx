'use client';

import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Sparkles, Plus } from 'lucide-react';
import { THEME } from './theme';

const RESPONSE = "Sure — I'll split this into 3 tasks and add them to Doing.";

const SUBTASKS = [
  { title: 'Design onboarding flow', estimate: '3h', priority: 'medium' },
  { title: 'Write onboarding copy', estimate: '1h', priority: 'low' },
  { title: 'Build checklist UI', estimate: '2h', priority: 'medium' },
] as const;

export default function AiScreen({ active }: { active: boolean }) {
  const [charIndex, setCharIndex] = useState(0);
  const [showCards, setShowCards] = useState(false);
  const [showButton, setShowButton] = useState(false);

  useEffect(() => {
    if (!active) { setCharIndex(0); setShowCards(false); setShowButton(false); return; }
    if (charIndex < RESPONSE.length) {
      const t = setTimeout(() => setCharIndex(c => c + 1), 22);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => setShowCards(true), 400);
    return () => clearTimeout(t);
  }, [active, charIndex]);

  useEffect(() => {
    if (!showCards) return;
    const t = setTimeout(() => setShowButton(true), 900);
    return () => clearTimeout(t);
  }, [showCards]);

  return (
    <div className="flex h-full w-full flex-col" style={{ background: THEME.bg, fontFamily: 'Inter, system-ui, sans-serif' }}>
      <div className="flex flex-1 flex-col gap-4 overflow-hidden px-8 py-6">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg" style={{ background: THEME.amberSoft }}>
            <Sparkles size={14} color={THEME.amber} />
          </div>
          <div className="text-[18px] font-bold" style={{ color: THEME.ink }}>AI Assistant</div>
        </div>

        {/* User prompt bubble */}
        <div className="flex justify-end">
          <div className="max-w-[75%] rounded-2xl rounded-br-sm px-4 py-2.5 text-[17px]" style={{ background: THEME.amberSoft, color: THEME.ink }}>
            Break down: launch onboarding flow
          </div>
        </div>

        {/* AI response bubble, typewriter */}
        <div className="flex justify-start">
          <div className="max-w-[80%] rounded-2xl rounded-bl-sm px-4 py-2.5 text-[17px] leading-relaxed" style={{ background: THEME.surface, border: `1px solid ${THEME.line}`, color: THEME.ink, minHeight: 42 }}>
            {RESPONSE.slice(0, charIndex)}
            {charIndex < RESPONSE.length && (
              <span
                className="ml-0.5 inline-block"
                style={{ width: 8, height: 16, background: THEME.amber, verticalAlign: 'text-bottom', animation: 'ai-cursor-blink 1s step-end infinite' }}
              />
            )}
          </div>
        </div>

        {/* Generated subtasks - a full-width row of 3 cards, not a narrow
            column, so the screen reads as busy/real rather than leaving
            most of the window as bare background. */}
        <div className="mt-1 flex-1">
          <AnimatePresence>
            {showCards && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                <div className="mb-2.5 flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ background: THEME.amber }} />
                  <span className="text-[13px] font-semibold" style={{ color: THEME.muted }}>Generated 3 tasks</span>
                </div>
                <div className="flex gap-3">
                  {SUBTASKS.map((task, i) => (
                    <motion.div
                      key={task.title}
                      initial={{ opacity: 0, y: 18, scale: 0.92 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      transition={{ delay: i * 0.18, type: 'spring', stiffness: 300, damping: 22 }}
                      className="flex-1 rounded-lg px-3 py-3"
                      style={{ background: THEME.surface, border: `1px solid ${THEME.line}` }}
                    >
                      <div className="text-[15px] font-medium leading-snug" style={{ color: THEME.ink }}>{task.title}</div>
                      <div className="mt-2.5 flex items-center gap-1.5">
                        <span
                          className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                          style={{ background: THEME.pastel.gray, color: THEME.muted }}
                        >
                          {task.estimate}
                        </span>
                        <span
                          className="rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize"
                          style={{ background: `${THEME.priority[task.priority]}26`, color: THEME.priority[task.priority] }}
                        >
                          {task.priority}
                        </span>
                      </div>
                    </motion.div>
                  ))}
                </div>
                <AnimatePresence>
                  {showButton && (
                    <motion.button
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.3 }}
                      className="mt-3.5 inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-[13px] font-bold"
                      style={{ background: THEME.amber, color: '#fff' }}
                    >
                      <Plus size={13} />
                      Add to board
                    </motion.button>
                  )}
                </AnimatePresence>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
