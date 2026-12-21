'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { motion, AnimatePresence, useReducedMotion, type MotionValue } from 'framer-motion';
import { computeMatrix3d, type Point } from '@/lib/quadmatrix';
import { SCREEN_CORNERS, quadClipPath } from '@/lib/laptopscreencorners';
import KanbanScreen from '@/components/herolaptop/kanbanscreen';
import TimerScreen from '@/components/herolaptop/timerscreen';
import AnalyticsScreen from '@/components/herolaptop/analyticsscreen';
import AiScreen from '@/components/herolaptop/aiscreen';
import WelcomeScreen from '@/components/herolaptop/welcomescreen';
import ReadyScreen from '@/components/herolaptop/readyscreen';
import AppChrome, { CHROME_HEIGHT } from '@/components/herolaptop/appchrome';
import { Wallpaper, MenuBar, Dock, MENU_BAR_HEIGHT } from '@/components/herolaptop/macdesktop';
import { THEME } from '@/components/herolaptop/theme';

// Set to true only while tuning the screen corners: fills the quad with
// 50% red instead of real content so the margin can be screenshotted and
// compared against the source photo. Must be false before shipping.
const DEBUG_RED_GLASS = false;

const STAGE_W = 960;
const STAGE_H = 600;

// The Valex window floats on the desktop at roughly 80% of the screen,
// leaving the vivid wallpaper visible as a margin and under the menu bar
// and dock, instead of filling the entire glass edge-to-edge.
const WINDOW_W = 880;
const WINDOW_H = 460;
const WINDOW_LEFT = (STAGE_W - WINDOW_W) / 2;
const WINDOW_TOP = MENU_BAR_HEIGHT + (STAGE_H - MENU_BAR_HEIGHT - 66 - WINDOW_H) / 2;

export type Phase = 'boot' | 'welcome' | 'board' | 'timer' | 'analytics' | 'ai' | 'ready';
const CYCLE: Phase[] = ['board', 'timer', 'analytics', 'ai'];
const CYCLE_MS = 3500;
const WINDOW_OPEN_DELAY = 300;
const WINDOW_OPEN_DURATION = 550;
// Shown once, right after boot, before the app screens start cycling - long
// enough to read the wordmark and tagline without holding up the demo.
const WELCOME_MS = 2500;
// Total elapsed time from mount to the moment the welcome screen hands off
// to the board screen - the desk scene's own discovery hint (object
// light-up + hint pill) times itself off this so it starts right as the
// welcome screen ends, instead of guessing a separate duration that could
// drift out of sync with this one.
export const WELCOME_SEQUENCE_MS = WINDOW_OPEN_DELAY + WINDOW_OPEN_DURATION + WELCOME_MS;
const SWIPE_DIRECTIONS: Array<'left' | 'up'> = ['left', 'up', 'left', 'up'];

interface LaptopScreenProps {
  onPhaseChange?: (phase: Phase) => void;
  /* When set, immediately swipes to and holds this phase instead of the
     normal auto-cycle - used for the hover "takeover" effect, where a
     desk object forces its own feature screen onto the laptop. Clearing
     it (back to undefined) resumes the normal cycle from wherever it
     left off. */
  forcedPhase?: Phase | null;
  /* Stops the auto-cycle timer and the current screen's own internal loop
     while the hero is scrolled out of view. */
  paused?: boolean;
  /* 0->1 - fades the whole screen to black, like a monitor powering off.
     Driven externally (the "desk clears" scroll transition) via a
     MotionValue so it updates without a React re-render per scroll tick;
     left undefined wherever that transition doesn't apply (the mobile
     standalone laptop, the logged-in app shell). */
  sleepOpacity?: MotionValue<number>;
  /* When set, the screen mounts directly in this phase with the window
     already open - no boot animation, no welcome detour, no auto-cycle.
     Used by the ending "lights back on" scene, which holds one static
     screen rather than replaying the hero's demo cycle. */
  startPhase?: Phase;
  /* Click handler for the 'ready' screen's "Try demo" button. */
  onReadyAction?: () => void;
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

export default function LaptopScreen({ onPhaseChange, forcedPhase, paused = false, sleepOpacity, startPhase, onReadyAction }: LaptopScreenProps) {
  const shouldReduceMotion = useReducedMotion();
  const wrapRef = useRef<HTMLDivElement>(null);
  const [matrix, setMatrix] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>(startPhase ?? (shouldReduceMotion ? 'board' : 'boot'));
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
        { x: SCREEN_CORNERS.topLeft.x * w, y: SCREEN_CORNERS.topLeft.y * h },
        { x: SCREEN_CORNERS.topRight.x * w, y: SCREEN_CORNERS.topRight.y * h },
        { x: SCREEN_CORNERS.bottomRight.x * w, y: SCREEN_CORNERS.bottomRight.y * h },
        { x: SCREEN_CORNERS.bottomLeft.x * w, y: SCREEN_CORNERS.bottomLeft.y * h },
      ];
      setMatrix(computeMatrix3d(src, dst));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Boot = the window opening (a brief pause, then a scale-up), then the
  // welcome screen, then cycling starts. Reduced-motion skips straight to a
  // static, already-open window on the board screen - the welcome screen's
  // only real content beyond text is the drifting cursor, not worth a
  // dedicated detour once motion is off.
  useEffect(() => {
    if (shouldReduceMotion || startPhase) return;
    const bootTimer = setTimeout(() => setPhase('welcome'), WINDOW_OPEN_DELAY + WINDOW_OPEN_DURATION);
    return () => clearTimeout(bootTimer);
  }, [shouldReduceMotion, startPhase]);

  // Welcome is shown once, right after boot, then swipes into the normal
  // cycle on its own timer - never re-entered afterward, since nothing ever
  // sets phase back to 'welcome' again after this.
  useEffect(() => {
    if (phase !== 'welcome') return;
    const timer = setTimeout(() => setPhase(CYCLE[0]), WELCOME_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  useEffect(() => {
    if (shouldReduceMotion || paused || startPhase || phase === 'boot' || phase === 'welcome' || hovered || forcedPhase) return;
    const timer = setTimeout(() => {
      setCycleIndex(prev => {
        const next = (prev + 1) % CYCLE.length;
        setPhase(CYCLE[next]);
        return next;
      });
    }, CYCLE_MS);
    return () => clearTimeout(timer);
  }, [phase, cycleIndex, hovered, shouldReduceMotion, forcedPhase, paused, startPhase]);

  // The takeover itself - swipes straight to the forced phase the instant
  // an object is hovered, and lets the effect above resume the normal
  // cycle (from wherever cycleIndex was) the instant it's released. Guarded
  // against 'welcome' too, so an eager hover during the welcome screen's
  // brief window can't cut it short.
  useEffect(() => {
    if (forcedPhase && phase !== 'boot' && phase !== 'welcome') setPhase(forcedPhase);
  }, [forcedPhase, phase]);

  const direction = SWIPE_DIRECTIONS[cycleIndex % SWIPE_DIRECTIONS.length];
  const variant = SWIPE_VARIANTS[direction];

  const renderScreen = useCallback((p: Phase) => {
    switch (p) {
      case 'welcome': return <WelcomeScreen active={phase === 'welcome' && !paused} />;
      case 'board': return <KanbanScreen active={phase === 'board' && !shouldReduceMotion && !paused} />;
      case 'timer': return <TimerScreen active={phase === 'timer' && !paused} />;
      case 'analytics': return <AnalyticsScreen active={phase === 'analytics' && !paused} />;
      case 'ai': return <AiScreen active={phase === 'ai' && !paused} />;
      case 'ready': return <ReadyScreen active={phase === 'ready' && !paused} onTryDemo={onReadyAction} />;
      default: return null;
    }
  }, [phase, shouldReduceMotion, paused, onReadyAction]);

  return (
    <div
      ref={wrapRef}
      className="relative h-full w-full"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        // One quad, clipped once - SCREEN_CORNERS is the only boundary
        // content is ever mapped or clipped to, so there's no second,
        // independently-maintained shape it could drift out of sync with.
        // The dark fill shows through anywhere real content doesn't quite
        // reach (there's no separate "bezel" region to speak of; the glass
        // corners ARE the visible edge of the screen). No dimming filter
        // on purpose - the screen is the brightest, most colorful thing in
        // the scene, like a real display in a dark room, not a muted
        // sticker.
        clipPath: quadClipPath(SCREEN_CORNERS),
        background: 'linear-gradient(155deg, #0c0c0c 0%, #000 65%)',
        boxShadow: 'inset 0 0 14px rgba(0,0,0,0.65)',
      }}
    >
      <div className="absolute inset-0 overflow-hidden">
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
                        key={phase === 'boot' ? 'welcome' : phase}
                        className="h-full w-full"
                        initial={shouldReduceMotion ? false : variant.initial}
                        animate={variant.animate}
                        exit={shouldReduceMotion ? undefined : variant.exit}
                        transition={{ duration: 0.45, ease: [0.3, 0.7, 0.4, 1] }}
                      >
                        {renderScreen(phase === 'boot' ? 'welcome' : phase)}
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
        {/* Realism: faint diagonal glass reflection, concentrated top-left.
            Kept subtle on purpose - a white highlight that reads as "glossy
            glass" over a dark screen starts reading as a washed-out haze
            once the content behind it is itself light/bright. */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{ background: 'linear-gradient(125deg, rgba(255,255,255,0.03) 0%, transparent 28%)' }}
        />
        {/* Realism: very light film grain to match the photo's texture -
            multiply instead of overlay, since overlay brightens a light
            background's highlights as much as it darkens its shadows,
            which reads as a milky haze rather than grain on light content. */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            opacity: 0.035,
            mixBlendMode: 'multiply',
            backgroundImage:
              "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='120' height='120'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/></filter><rect width='100%25' height='100%25' filter='url(%23n)'/></svg>\")",
            backgroundSize: '160px 160px',
          }}
        />
        {/* "Lights off" - the screen going to sleep, like a monitor
            powering down. Plain opacity (no filter/blur), inside the same
            clipPath as everything else above so it only ever covers the
            screen's real quad shape, never spilling onto the bezel. */}
        {sleepOpacity && (
          <motion.div className="pointer-events-none absolute inset-0 bg-black" style={{ opacity: sleepOpacity }} />
        )}
      </div>
    </div>
  );
}
