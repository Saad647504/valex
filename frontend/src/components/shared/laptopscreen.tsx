'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { computeMatrix3d, type Point } from '@/lib/quadmatrix';
import KanbanScreen from '@/components/herolaptop/kanbanscreen';
import TimerScreen from '@/components/herolaptop/timerscreen';
import AnalyticsScreen from '@/components/herolaptop/analyticsscreen';
import AiScreen from '@/components/herolaptop/aiscreen';

// The outer lid shape (bezel's OUTER edge), measured directly from the
// source photo's pixels (see deskscene.tsx for how this bounding box is
// placed): very slightly narrower at the bottom than the top, not a plain
// rectangle. This stays visible as the black bezel housing - content never
// renders out this far.
const CORNER_FRACTIONS = {
  topLeft: { x: 0, y: 0 },
  topRight: { x: 1, y: 0 },
  bottomRight: { x: 0.984, y: 1 },
  bottomLeft: { x: 0.012, y: 1 },
};

// How far the actual display glass sits inside that outer lid edge, as a
// fraction of the lid's own local (s,t) parameter space - not pixels - so it
// insets correctly even though the lid is a trapezoid, not a rectangle.
// Bottom is thicker than the other three sides, like a real laptop's chin.
const GLASS_INSET = { top: 0.05, side: 0.05, bottom: 0.12 };

// Set to true only while tuning GLASS_INSET: fills the glass quad with 50%
// red instead of real content so the bezel margin can be screenshotted and
// compared against the source photo. Must be false before shipping.
const DEBUG_RED_GLASS = false;

function bilerpQuad(
  corners: { topLeft: Point; topRight: Point; bottomLeft: Point; bottomRight: Point },
  s: number,
  t: number
): Point {
  const top = {
    x: corners.topLeft.x + (corners.topRight.x - corners.topLeft.x) * s,
    y: corners.topLeft.y + (corners.topRight.y - corners.topLeft.y) * s,
  };
  const bottom = {
    x: corners.bottomLeft.x + (corners.bottomRight.x - corners.bottomLeft.x) * s,
    y: corners.bottomLeft.y + (corners.bottomRight.y - corners.bottomLeft.y) * s,
  };
  return { x: top.x + (bottom.x - top.x) * t, y: top.y + (bottom.y - top.y) * t };
}

const GLASS_FRACTIONS = {
  topLeft: bilerpQuad(CORNER_FRACTIONS, GLASS_INSET.side, GLASS_INSET.top),
  topRight: bilerpQuad(CORNER_FRACTIONS, 1 - GLASS_INSET.side, GLASS_INSET.top),
  bottomRight: bilerpQuad(CORNER_FRACTIONS, 1 - GLASS_INSET.side, 1 - GLASS_INSET.bottom),
  bottomLeft: bilerpQuad(CORNER_FRACTIONS, GLASS_INSET.side, 1 - GLASS_INSET.bottom),
};

function quadClipPath(corners: { topLeft: Point; topRight: Point; bottomRight: Point; bottomLeft: Point }): string {
  return `polygon(${corners.topLeft.x * 100}% ${corners.topLeft.y * 100}%, ${corners.topRight.x * 100}% ${corners.topRight.y * 100}%, ${corners.bottomRight.x * 100}% ${corners.bottomRight.y * 100}%, ${corners.bottomLeft.x * 100}% ${corners.bottomLeft.y * 100}%)`;
}

const STAGE_W = 960;
const STAGE_H = 600;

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
        style={{ fontSize: 58, letterSpacing: '0.5em' }}
        initial={{ opacity: 0, letterSpacing: '0.5em' }}
        animate={{ opacity: 1, letterSpacing: '0.08em' }}
        transition={{ duration: 0.9, delay: 0.2, ease: 'easeOut' }}
      >
        VALEX
      </motion.div>
      <motion.div
        className="mt-8 h-[3px] overflow-hidden rounded-full bg-white/10"
        style={{ width: 190 }}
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

  // Map the flat 960x600 stage onto the glass's real measured corners,
  // recomputed whenever the screen's own rendered size changes so it never
  // drifts out of alignment at a different canvas scale.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      if (w === 0 || h === 0) return;
      const src: [Point, Point, Point, Point] = [
        { x: 0, y: 0 },
        { x: STAGE_W, y: 0 },
        { x: STAGE_W, y: STAGE_H },
        { x: 0, y: STAGE_H },
      ];
      const dst: [Point, Point, Point, Point] = [
        { x: GLASS_FRACTIONS.topLeft.x * w, y: GLASS_FRACTIONS.topLeft.y * h },
        { x: GLASS_FRACTIONS.topRight.x * w, y: GLASS_FRACTIONS.topRight.y * h },
        { x: GLASS_FRACTIONS.bottomRight.x * w, y: GLASS_FRACTIONS.bottomRight.y * h },
        { x: GLASS_FRACTIONS.bottomLeft.x * w, y: GLASS_FRACTIONS.bottomLeft.y * h },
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
        // Bezel housing - the outer lid edge. The glass sits well inside
        // this (see GLASS_FRACTIONS below), so a visible black margin shows
        // on all sides, thicker at the bottom like a real laptop's chin.
        clipPath: quadClipPath(CORNER_FRACTIONS),
        background: 'linear-gradient(155deg, #0c0c0c 0%, #000 65%)',
        filter: 'brightness(0.92)',
      }}
    >
      {/* Glass area - clipped to its own (smaller) quad, independent of the
          bezel housing above, so content can never bleed into the bezel. */}
      <div
        className="absolute inset-0 overflow-hidden"
        style={{ clipPath: quadClipPath(GLASS_FRACTIONS) }}
      >
        {DEBUG_RED_GLASS ? (
          <div className="absolute inset-0" style={{ background: 'rgba(255,0,0,0.5)' }} />
        ) : (
          matrix && (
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
          )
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
    </div>
  );
}
