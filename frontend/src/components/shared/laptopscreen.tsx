'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { computeMatrix3d, type Point } from '@/lib/quadmatrix';
import KanbanScreen from '@/components/herolaptop/kanbanscreen';
import TimerScreen from '@/components/herolaptop/timerscreen';
import AnalyticsScreen from '@/components/herolaptop/analyticsscreen';
import AiScreen from '@/components/herolaptop/aiscreen';
import AppChrome, { CHROME_HEIGHT } from '@/components/herolaptop/appchrome';
import { Wallpaper, MenuBar, Dock, MENU_BAR_HEIGHT } from '@/components/herolaptop/macdesktop';
import { THEME } from '@/components/herolaptop/theme';

// The outer lid shape (bezel's OUTER edge). Re-measured directly from the
// source photo's pixels: the real photo is very close to a flat rectangle
// (the lid is photographed almost head-on), so a small deliberate taper is
// applied on top of the measurement - top edge a touch narrower than the
// bottom - so the screen reads as a lid tilted back in perspective instead
// of a flat rectangle pasted on top.
const CORNER_FRACTIONS = {
  topLeft: { x: 0.025, y: 0 },
  topRight: { x: 0.975, y: 0.012 },
  bottomRight: { x: 0.99, y: 0.99 },
  bottomLeft: { x: 0.005, y: 0.995 },
};

// How far the actual display glass sits inside that outer lid edge, as a
// fraction of the lid's own local (s,t) parameter space - not pixels - so it
// insets correctly even though the lid is a trapezoid, not a rectangle. A
// real MacBook's bezel is thin and nearly even on three sides, only a
// little thicker along the bottom chin - the content should fill almost
// the entire display, not leave a thick black margin.
const GLASS_INSET = { top: 0.02, side: 0.025, bottom: 0.045 };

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

// The Valex window floats on the desktop at roughly 80% of the screen,
// leaving the vivid wallpaper visible as a margin and under the menu bar
// and dock, instead of filling the entire glass edge-to-edge.
const WINDOW_W = 880;
const WINDOW_H = 460;
const WINDOW_LEFT = (STAGE_W - WINDOW_W) / 2;
const WINDOW_TOP = MENU_BAR_HEIGHT + (STAGE_H - MENU_BAR_HEIGHT - 66 - WINDOW_H) / 2;

type Phase = 'boot' | 'board' | 'timer' | 'analytics' | 'ai';
const CYCLE: Phase[] = ['board', 'timer', 'analytics', 'ai'];
const CYCLE_MS = 3500;
const WINDOW_OPEN_DELAY = 300;
const WINDOW_OPEN_DURATION = 550;
const SWIPE_DIRECTIONS: Array<'left' | 'up'> = ['left', 'up', 'left', 'up'];

interface LaptopScreenProps {
  onPhaseChange?: (phase: Phase) => void;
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

  // Boot = the window opening (a brief pause, then a scale-up), then start
  // cycling. Reduced-motion skips straight to a static, already-open window.
  useEffect(() => {
    if (shouldReduceMotion) return;
    const bootTimer = setTimeout(() => setPhase(CYCLE[0]), WINDOW_OPEN_DELAY + WINDOW_OPEN_DURATION);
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
      }}
    >
      {/* Glass area - clipped to its own (smaller) quad, independent of the
          bezel housing above, so content can never bleed into the bezel.
          No dimming filter here on purpose - the screen is the brightest,
          most colorful thing in the scene, like a real display in a dark
          room, not a muted sticker. */}
      <div
        className="absolute inset-0 overflow-hidden"
        style={{ clipPath: quadClipPath(GLASS_FRACTIONS), boxShadow: 'inset 0 0 14px rgba(0,0,0,0.65)' }}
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
              <Wallpaper />
              <MenuBar />

              {/* The Valex window - boot is the window opening (scale +
                  fade), everything after that is the swipe cycle inside it. */}
              <motion.div
                className="absolute overflow-hidden rounded-xl"
                style={{
                  left: WINDOW_LEFT,
                  top: WINDOW_TOP,
                  width: WINDOW_W,
                  height: WINDOW_H,
                  boxShadow: '0 30px 70px rgba(0,0,0,0.55), 0 10px 24px rgba(0,0,0,0.4)',
                }}
                initial={false}
                animate={{
                  scale: shouldReduceMotion ? 1 : phase === 'boot' ? 0.85 : 1,
                  opacity: shouldReduceMotion ? 1 : phase === 'boot' ? 0 : 1,
                }}
                transition={{ duration: WINDOW_OPEN_DURATION / 1000, ease: [0.2, 0.8, 0.3, 1] }}
              >
                <div className="flex h-full w-full flex-col" style={{ background: THEME.bg }}>
                  <AppChrome />
                  <div className="relative flex-1 overflow-hidden">
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.div
                        key={phase === 'boot' ? 'board' : phase}
                        className="h-full w-full"
                        initial={shouldReduceMotion ? false : variant.initial}
                        animate={variant.animate}
                        exit={shouldReduceMotion ? undefined : variant.exit}
                        transition={{ duration: 0.45, ease: [0.3, 0.7, 0.4, 1] }}
                      >
                        {renderScreen(phase === 'boot' ? 'board' : phase)}
                      </motion.div>
                    </AnimatePresence>
                  </div>
                </div>
              </motion.div>

              <Dock />
            </div>
          )
        )}

        {/* Realism: soft edge vignette */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{ background: 'radial-gradient(ellipse 85% 80% at center, transparent 60%, rgba(0,0,0,0.16) 100%)' }}
        />
        {/* Realism: faint diagonal glass reflection, concentrated top-left */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{ background: 'linear-gradient(125deg, rgba(255,255,255,0.05) 0%, transparent 32%)' }}
        />
        {/* Realism: very light film grain to match the photo's texture */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            opacity: 0.05,
            mixBlendMode: 'overlay',
            backgroundImage:
              "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='120' height='120'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/></filter><rect width='100%25' height='100%25' filter='url(%23n)'/></svg>\")",
            backgroundSize: '160px 160px',
          }}
        />
      </div>
    </div>
  );
}
