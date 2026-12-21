'use client';

import { motion } from 'framer-motion';
import { ArrowRight } from 'lucide-react';
import { THEME } from './theme';

// The ending scene's own screen: a calm, already-settled state (no boot/
// cycle here - see laptopscreen.tsx's `startPhase`) with one real, clickable
// action. Mirrors welcomescreen.tsx's layout/type scale so it reads as the
// same product, not a different mockup.
export default function ReadyScreen({ active, onTryDemo }: { active: boolean; onTryDemo?: () => void }) {
  return (
    <div
      className="flex h-full w-full flex-col items-center justify-center gap-6"
      style={{ background: THEME.bg, fontFamily: 'Inter, system-ui, sans-serif' }}
    >
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: active ? 1 : 0, y: active ? 0 : 10 }}
        transition={{ duration: 0.5, ease: 'easeOut' }}
        className="text-center"
      >
        <div className="text-[40px] font-extrabold tracking-tight" style={{ color: THEME.ink }}>
          Your board is ready.
        </div>
        <div className="mt-2 text-[16px]" style={{ color: THEME.muted }}>
          Jump in and see it live.
        </div>
      </motion.div>

      <motion.button
        type="button"
        onClick={onTryDemo}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: active ? 1 : 0, y: active ? 0 : 10 }}
        transition={{ duration: 0.5, delay: 0.15, ease: 'easeOut' }}
        className="pointer-events-auto inline-flex items-center gap-2 rounded-full px-6 py-3 text-[15px] font-bold"
        style={{ background: THEME.amber, color: THEME.bg }}
      >
        Try demo
        <ArrowRight size={16} />
      </motion.button>
    </div>
  );
}
