'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { computeMatrix3d } from '@/lib/quadmatrix';
import KanbanScreen from '@/components/herolaptop/kanbanscreen';
import TimerScreen from '@/components/herolaptop/timerscreen';
import AnalyticsScreen from '@/components/herolaptop/analyticsscreen';
import AiScreen from '@/components/herolaptop/aiscreen';

// The screen's actual visible shape, measured directly from the source
// photo's pixels (see deskscene.tsx for how this bounding box is placed):
// very slightly narrower at the bottom than the top, not a plain rectangle.
const CORNER_FRACTIONS = {
  topLeft: { x: 0, y: 0 },
  topRight: { x: 1, y: 0 },
  bottomRight: { x: 0.984, y: 1 },
  bottomLeft: { x: 0.012, y: 1 },
};

const STAGE_W = 1440;
const STAGE_H = 900;

type Phase = 'boot' | 'board' | 'timer' | 'analytics' | 'ai';
const CYCLE: Phase[] = ['board', 'timer', 'analytics', 'ai'];
const CYCLE_MS = 3500;
const SWIPE_DIRECTIONS: Array<'left' | 'up'> = ['left', 'up', 'left', 'up'];

interface LaptopScreenProps {
  onPhaseChange?: (phase: Phase) => void;
}

function BootSequence() {
  return (
    <motion.div
      key="boot"
      className="flex h-full w-full flex-col items-center justify-center bg-black"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.4 }}
    >
      <motion.div
        className="font-bold text-white"
        style={{ fontSize: 88, letterSpacing: '0.5em' }}
        initial={{ opacity: 0, letterSpacing: '0.5em' }}
        animate={{ opacity: 1, letterSpacing: '0.08em' }}
        transition={{ duration: 0.9, delay: 0.2, ease: 'easeOut' }}
      >
        VALEX
      </motion.div>
      <motion.div
        className="mt-10 h-[3px] overflow-hidden rounded-full bg-white/10"
        style={{ width: 280 }}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 1 }}
      >
        <motion.div
          className="h-full rounded-full bg-amber-400"
          initial={{ width: '0%' }}
          animate={{ width: '100%' }}
          transition={{ duration: 1, delay: 1, ease: 'easeInOut' }}
        />
      </motion.div>
      <motion.div
        className="mt-4 text-sm tracking-wide text-slate-400"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 1.2, duration: 0.5 }}
      >
        Syncing your workspace&hellip;
      </motion.div>
    </motion.div>
  );
}

const SWIPE_VARIANTS = {
  left: {
    initial: { opacity: 0, x: 60, scale: 1.02, filter: 'blur(6px)' },
    animate: { opacity: 1, x: 0, scale: 1, filter: 'blur(0px)' },
    exit: { opacity: 0, x: -60, scale: 0.96, filter: 'blur(6px) brightness(0.7)' },
  },
  up: {
    initial: { opacity: 0, y: 60, scale: 1.02, filter: 'blur(6px)' },
    animate: { opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' },
    exit: { opacity: 0, y: -60, scale: 0.96, filter: 'blur(6px) brightness(0.7)' },
  },
};

export default function LaptopScreen({ onPhaseChange }: LaptopScreenProps) {
  const shouldReduceMotion = useReducedMotion();
  const wrapRef = useRef<HTMLDivElement>(null);
  const [matrix, setMatrix] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>(shouldReduceMotion ? 'board' : 'boot');
  const [cycleIndex, setCycleIndex] = useState(0);
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    onPhaseChange?.(phase);
  }, [phase, onPhaseChange]);

  // Map the flat 1440x900 stage onto the screen's real measured corners,
  // recomputed whenever the screen's own rendered size changes so it never
  // drifts out of alignment at a different canvas scale.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      if (w === 0 || h === 0) return;
      const src: [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }] = [
        { x: 0, y: 0 },
        { x: STAGE_W, y: 0 },
        { x: STAGE_W, y: STAGE_H },
        { x: 0, y: STAGE_H },
      ];
      const dst: [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }] = [
        { x: CORNER_FRACTIONS.topLeft.x * w, y: CORNER_FRACTIONS.topLeft.y * h },
        { x: CORNER_FRACTIONS.topRight.x * w, y: CORNER_FRACTIONS.topRight.y * h },
        { x: CORNER_FRACTIONS.bottomRight.x * w, y: CORNER_FRACTIONS.bottomRight.y * h },
        { x: CORNER_FRACTIONS.bottomLeft.x * w, y: CORNER_FRACTIONS.bottomLeft.y * h },
      ];
      setMatrix(computeMatrix3d(src, dst));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Boot once, then start cycling. Reduced-motion skips straight to a
  // static board and never advances.
  useEffect(() => {
    if (shouldReduceMotion) return;
    const bootTimer = setTimeout(() => setPhase(CYCLE[0]), 2000);
    return () => clearTimeout(bootTimer);
  }, [shouldReduceMotion]);

  useEffect(() => {
    if (shouldReduceMotion || phase === 'boot' || hovered) return;
    const timer = setTimeout(() => {
      setCycleIndex(prev => {
        const next = (prev + 1) % CYCLE.length;
        setPhase(CYCLE[next]);
        return next;
      });
    }, CYCLE_MS);
    return () => clearTimeout(timer);
  }, [phase, cycleIndex, hovered, shouldReduceMotion]);

  const direction = SWIPE_DIRECTIONS[cycleIndex % SWIPE_DIRECTIONS.length];
  const variant = SWIPE_VARIANTS[direction];

  const renderScreen = useCallback((p: Phase) => {
    switch (p) {
      case 'board': return <KanbanScreen active={phase === 'board' && !shouldReduceMotion} />;
      case 'timer': return <TimerScreen active={phase === 'timer'} />;
      case 'analytics': return <AnalyticsScreen active={phase === 'analytics'} />;
      case 'ai': return <AiScreen active={phase === 'ai'} />;
      default: return null;
    }
  }, [phase, shouldReduceMotion]);

  return (
    <div
      ref={wrapRef}
      className="relative h-full w-full"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        // Bezel + glass housing - the matrix3d-mapped stage sits inside this,
        // clipped to the same trapezoid so nothing ever touches the bezel.
        clipPath: `polygon(${CORNER_FRACTIONS.topLeft.x * 100}% ${CORNER_FRACTIONS.topLeft.y * 100}%, ${CORNER_FRACTIONS.topRight.x * 100}% ${CORNER_FRACTIONS.topRight.y * 100}%, ${CORNER_FRACTIONS.bottomRight.x * 100}% ${CORNER_FRACTIONS.bottomRight.y * 100}%, ${CORNER_FRACTIONS.bottomLeft.x * 100}% ${CORNER_FRACTIONS.bottomLeft.y * 100}%)`,
        background: '#000',
        filter: 'brightness(0.92)',
      }}
    >
      {matrix && (
        <div
          className="absolute left-0 top-0 overflow-hidden"
          style={{
            width: STAGE_W,
            height: STAGE_H,
            transform: matrix,
            transformOrigin: '0 0',
          }}
        >
          <AnimatePresence mode="wait" initial={false}>
            {phase === 'boot' ? (
              <BootSequence />
            ) : (
              <motion.div
                key={phase}
                className="h-full w-full"
                initial={shouldReduceMotion ? false : variant.initial}
                animate={variant.animate}
                exit={shouldReduceMotion ? undefined : variant.exit}
                transition={{ duration: 0.45, ease: [0.3, 0.7, 0.4, 1] }}
              >
                {renderScreen(phase)}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* Realism: soft edge vignette */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{ background: 'radial-gradient(ellipse 85% 80% at center, transparent 55%, rgba(0,0,0,0.22) 100%)' }}
      />
      {/* Realism: diagonal glass reflection */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{ background: 'linear-gradient(115deg, transparent 30%, rgba(255,255,255,0.06) 48%, transparent 62%)' }}
      />
    </div>
  );
}
