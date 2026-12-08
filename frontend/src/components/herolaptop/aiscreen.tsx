'use client';

import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Sparkles } from 'lucide-react';
import AppChrome from './appchrome';
import { THEME } from './theme';

const RESPONSE = "Sure — I'll split this into 3 tasks and add them to Doing.";

const SUBTASKS = [
  { title: 'Design onboarding flow', priority: 'medium' },
  { title: 'Write onboarding copy', priority: 'low' },
  { title: 'Build onboarding checklist UI', priority: 'medium' },
] as const;

export default function AiScreen({ active }: { active: boolean }) {
  const [charIndex, setCharIndex] = useState(0);
  const [showCards, setShowCards] = useState(false);

  useEffect(() => {
    if (!active) { setCharIndex(0); setShowCards(false); return; }
    if (charIndex < RESPONSE.length) {
      const t = setTimeout(() => setCharIndex(c => c + 1), 22);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => setShowCards(true), 400);
    return () => clearTimeout(t);
  }, [active, charIndex]);

  return (
    <div className="flex h-full w-full flex-col" style={{ background: THEME.bg, fontFamily: 'Inter, system-ui, sans-serif' }}>
      <AppChrome />
      <div className="flex flex-1 flex-col gap-4 overflow-hidden px-8 py-6">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg" style={{ background: THEME.amberSoft }}>
            <Sparkles size={14} color={THEME.amber} />
          </div>
          <div className="text-[16px] font-bold" style={{ color: THEME.ink }}>AI Assistant</div>
        </div>

        {/* User prompt bubble */}
        <div className="flex justify-end">
          <div className="max-w-[75%] rounded-2xl rounded-br-sm px-4 py-2.5 text-[15px]" style={{ background: THEME.amberSoft, color: THEME.ink }}>
            Break down: launch onboarding flow
          </div>
        </div>

        {/* AI response bubble, typewriter */}
        <div className="flex justify-start">
          <div className="max-w-[80%] rounded-2xl rounded-bl-sm px-4 py-2.5 text-[15px] leading-relaxed" style={{ background: THEME.surface, border: `1px solid ${THEME.line}`, color: THEME.ink, minHeight: 42 }}>
            {RESPONSE.slice(0, charIndex)}
            {charIndex < RESPONSE.length && (
              <span
                className="ml-0.5 inline-block"
                style={{ width: 8, height: 16, background: THEME.amber, verticalAlign: 'text-bottom', animation: 'ai-cursor-blink 1s step-end infinite' }}
              />
            )}
          </div>
        </div>

        {/* Generated subtasks flying into a mini board column */}
        <div className="mt-1 flex-1">
          <AnimatePresence>
            {showCards && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="w-[320px]">
                <div className="mb-2 flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ background: '#e8a855' }} />
                  <span className="text-[12px] font-semibold" style={{ color: THEME.muted }}>Added to Doing</span>
                </div>
                <div className="space-y-2">
                  {SUBTASKS.map((task, i) => (
                    <motion.div
                      key={task.title}
                      initial={{ opacity: 0, y: 18, scale: 0.92 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      transition={{ delay: i * 0.18, type: 'spring', stiffness: 300, damping: 22 }}
                      className="rounded-lg px-3 py-2.5"
                      style={{ background: THEME.surface, border: `1px solid ${THEME.line}` }}
                    >
                      <div className="truncate text-[14px] font-medium" style={{ color: THEME.ink }}>{task.title}</div>
                      <span
                        className="mt-1.5 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize"
                        style={{ background: `${THEME.priority[task.priority]}26`, color: THEME.priority[task.priority] }}
                      >
                        {task.priority}
                      </span>
                    </motion.div>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
