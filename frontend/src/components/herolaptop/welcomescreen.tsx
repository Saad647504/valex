'use client';

import { motion } from 'framer-motion';
import { MousePointer2 } from 'lucide-react';
import { THEME } from './theme';

export default function WelcomeScreen({ active }: { active: boolean }) {
  return (
    <div
      className="flex h-full w-full flex-col items-center justify-center gap-5"
      style={{ background: THEME.bg, fontFamily: 'Inter, system-ui, sans-serif' }}
    >
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: active ? 1 : 0, y: active ? 0 : 10 }}
        transition={{ duration: 0.5, ease: 'easeOut' }}
        className="text-center"
      >
        <div className="text-[48px] font-extrabold tracking-tight" style={{ color: THEME.ink }}>VALEX</div>
        <div className="mt-2 text-[18px]" style={{ color: THEME.muted }}>
          Real-time project boards for small teams
        </div>
      </motion.div>

      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: active ? 1 : 0 }}
        transition={{ duration: 0.5, delay: 0.35, ease: 'easeOut' }}
        className="flex items-center gap-1.5 text-[13px]"
        style={{ color: THEME.muted }}
      >
        {/* Tiny cursor drifting in a small loop - the only motion on this
            screen, a quiet hint that the scene itself is interactive before
            the hover takeover ever demonstrates it. */}
        <motion.span
          className="inline-flex"
          animate={{ x: [0, 7, 0], y: [0, 4, 0] }}
          transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
        >
          <MousePointer2 size={13} style={{ color: THEME.amber }} />
        </motion.span>
        Hover the desk to explore
      </motion.div>
    </div>
  );
}
