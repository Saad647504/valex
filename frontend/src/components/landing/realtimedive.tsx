'use client';

import { useEffect, useRef, useState } from 'react';
import { motion, useScroll, useTransform, useMotionValueEvent, useReducedMotion, MotionValue } from 'framer-motion';
import { MousePointer2 } from 'lucide-react';
import { THEME } from '@/components/herolaptop/theme';

const EASE = [0.22, 1, 0.36, 1] as const;

// Scroll-progress breakpoints for the whole pinned sequence (0 -> 1 across
// the section's full scroll distance). Keeping them as named constants
// instead of inline magic numbers so the three parts described in the brief
// (dive / morph / realtime) stay traceable to one place.
const DIVE_END = 0.45;
const MORPH_END = 0.55;

const BOARD_COLUMNS: { name: string; pastelBg: string; pastelInk: string }[] = [
  { name: 'To Do', pastelBg: THEME.pastel.lavender, pastelInk: THEME.pastelInk.lavender },
  { name: 'In Progress', pastelBg: THEME.pastel.yellow, pastelInk: THEME.pastelInk.yellow },
  { name: 'Done', pastelBg: THEME.pastel.mint, pastelInk: THEME.pastelInk.mint },
];

const OTHER_CARDS: Record<string, string[]> = {
  'To Do': ['Design onboarding flow', 'Write release notes'],
  'In Progress': ['Refactor auth middleware'],
  Done: ['Ship v1.2'],
};

const DRAGGED_CARD = 'Fix mobile nav overflow';

function MiniCard({ title, style }: { title: string; style?: React.CSSProperties }) {
  return (
    <div
      className="rounded-[6px] px-2.5 py-2 text-[11px] font-medium"
      style={{ background: THEME.surface, border: `1px solid ${THEME.line}`, color: THEME.ink, boxShadow: '0 1px 3px rgba(26,26,26,0.05)', ...style }}
    >
      {title}
    </div>
  );
}

// One Maya/Jordan app window - a simplified, static board (not the real
// KanbanBoard component, which carries its own live data/socket state).
// `synced` reveals the dragged card already sitting in Done, used for the
// right-hand window and for every reduced-motion/mobile fallback state.
// The drag itself - rendered as a normal flow item inside the "In Progress"
// column's own card list (not an absolutely-positioned overlay elsewhere),
// so at rest (before DRAG_START) its transform is a no-op and it sits
// exactly where a plain card would. The x/y it travels are relative to
// that same resting slot, landing it in the Done column of this same
// window - the cross-seam particle transfer is a separate, later effect.
const DRAG_START = 0.78;
const DRAG_END = 0.88;

function DraggedCardTravel({ p }: { p: MotionValue<number> }) {
  const x = useTransform(p, [DRAG_START, DRAG_END], [0, 172]);
  const y = useTransform(p, [DRAG_START, DRAG_END], [0, 56]);
  const scale = useTransform(p, [DRAG_START, DRAG_START + 0.02, DRAG_END - 0.03, DRAG_END], [1, 1.05, 1.03, 0.85]);
  // Dissolves right at the end of the drag, just before the particle
  // stream (which starts a touch later) carries it across the seam.
  const opacity = useTransform(p, [DRAG_START, DRAG_END - 0.015, DRAG_END], [1, 1, 0]);
  const cursorOpacity = useTransform(p, [DRAG_START - 0.04, DRAG_START, DRAG_END - 0.02, DRAG_END], [0, 1, 1, 0]);

  return (
    <motion.div className="relative" style={{ x, y, scale, opacity }}>
      <MiniCard title={DRAGGED_CARD} style={{ boxShadow: '0 8px 18px rgba(26,26,26,0.14)' }} />
      <motion.div
        className="absolute -top-5 left-1/2 flex -translate-x-1/2 items-center gap-1 whitespace-nowrap"
        style={{ opacity: cursorOpacity }}
      >
        <MousePointer2 size={13} color={THEME.amber} fill={THEME.amber} />
        <span className="rounded-full px-1.5 py-0.5 text-[9px] font-bold text-white" style={{ background: THEME.amber }}>Maya</span>
      </motion.div>
    </motion.div>
  );
}

function BoardWindow({
  name,
  synced,
  showSyncFlash,
  dragProgress,
}: {
  name: string;
  synced: boolean;
  showSyncFlash?: boolean;
  /* Only Maya's window drives the drag itself - Jordan's side only ever
     reacts to `synced`, once the particle transfer lands a copy there. */
  dragProgress?: MotionValue<number>;
}) {
  return (
    <div className="flex h-full w-full flex-col" style={{ background: THEME.bg, fontFamily: 'Inter, system-ui, sans-serif' }}>
      <div className="flex items-center justify-between px-5 py-3" style={{ borderBottom: `1px solid ${THEME.line}`, background: THEME.surfaceAlt }}>
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold" style={{ background: THEME.amber, color: '#fff' }}>
            {name[0]}
          </span>
          <span className="text-[13px] font-semibold" style={{ color: THEME.ink }}>{name}</span>
        </div>
        <span
          className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold"
          style={{ background: THEME.amberSoft, color: THEME.amber }}
        >
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: THEME.amber }} />
          Synced
        </span>
      </div>
      <div className="grid flex-1 grid-cols-3 gap-3 p-4">
        {BOARD_COLUMNS.map(col => (
          <div key={col.name} className="flex flex-col gap-2 rounded-lg p-2" style={{ background: THEME.surfaceAlt, border: `1px solid ${THEME.line}` }}>
            <div className="flex items-center gap-1.5 px-1 text-[11px] font-semibold" style={{ color: THEME.muted }}>
              <span className="h-2 w-2 rounded-full" style={{ background: col.pastelBg }} />
              {col.name}
            </div>
            <div className="flex flex-col gap-1.5">
              {OTHER_CARDS[col.name].map(t => <MiniCard key={t} title={t} />)}
              {/* The dragged card's resting slot - starts in "In Progress"
                  (left window only), ends up here in "Done" for both,
                  controlled entirely by the `synced` flag so the same
                  markup serves the live scroll-scrubbed state AND the
                  static reduced-motion/mobile fallback. */}
              {col.name === 'In Progress' && !synced && (
                dragProgress ? <DraggedCardTravel p={dragProgress} /> : <MiniCard title={DRAGGED_CARD} />
              )}
              {col.name === 'Done' && synced && (
                <motion.div
                  initial={showSyncFlash ? { opacity: 0, scale: 0.85 } : false}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.4, ease: EASE }}
                >
                  <MiniCard title={DRAGGED_CARD} />
                </motion.div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Headline({ p }: { p: MotionValue<number> }) {
  const line1X = useTransform(p, [0.58, 0.68], [40, 0]);
  const line1Opacity = useTransform(p, [0.58, 0.68], [0, 1]);
  const line2X = useTransform(p, [0.66, 0.76], [40, 0]);
  const line2Opacity = useTransform(p, [0.66, 0.76], [0, 1]);
  const subOpacity = useTransform(p, [0.76, 0.85], [0, 1]);

  return (
    <div className="pointer-events-none px-8 pt-16 md:px-16 md:pt-20">
      <h2 className="font-heading text-[2.6rem] font-extrabold leading-[1.15] tracking-tight md:text-[4.2rem]">
        <motion.span className="block" style={{ color: THEME.ink, x: line1X, opacity: line1Opacity }}>Real-time.</motion.span>
        <motion.span className="block" style={{ color: THEME.amber, x: line2X, opacity: line2Opacity }}>No refresh.</motion.span>
      </h2>
      <motion.p className="mt-4 max-w-md text-[15px]" style={{ color: THEME.muted, opacity: subOpacity }}>
        Every change shows up for your whole team instantly.
      </motion.p>
    </div>
  );
}

// The warm light-particle stream carrying the card's data across the seam
// once it's dropped - purely decorative, opacity + transform only.
const PARTICLE_START = 0.89;
const PARTICLE_END = 0.96;
const PARTICLE_COUNT = 7;

// Its own component (not an inline .map() callback) specifically so each
// particle's useTransform calls are made from a real component body - call
// them from inside a .map() callback instead and the hook-call order per
// render is no longer guaranteed stable, which is exactly what the Rules of
// Hooks exist to prevent.
function Particle({ p, index }: { p: MotionValue<number>; index: number }) {
  const delay = index * 0.006;
  const start = PARTICLE_START + delay;
  const end = Math.min(PARTICLE_END, start + 0.045);
  const x = useTransform(p, [start, end], ['0%', '100%']);
  const arcY = useTransform(p, [start, (start + end) / 2, end], [0, -28, 0]);
  const opacity = useTransform(p, [start - 0.005, start, end - 0.01, end], [0, 1, 1, 0]);

  return (
    <motion.span
      className="absolute left-1/2 top-1/2 h-1.5 w-1.5 rounded-full"
      style={{
        background: THEME.amber,
        boxShadow: '0 0 8px 2px rgba(217,140,63,0.6)',
        x,
        y: arcY,
        opacity,
        translateX: '-50%',
        translateY: `calc(-50% + ${index % 2 === 0 ? -6 : 6}px)`,
      }}
    />
  );
}

function ParticleStream({ p }: { p: MotionValue<number> }) {
  return (
    <>
      {Array.from({ length: PARTICLE_COUNT }).map((_, i) => (
        <Particle key={i} p={p} index={i} />
      ))}
    </>
  );
}

function LatencyCounter({ p }: { p: MotionValue<number> }) {
  const [ms, setMs] = useState(0);
  const opacity = useTransform(p, [0.86, 0.9, 0.98, 1], [0, 1, 1, 1]);

  useMotionValueEvent(p, 'change', latest => {
    const t = Math.max(0, Math.min(1, (latest - 0.9) / 0.07));
    setMs(Math.round(t * 38));
  });

  return (
    <motion.div
      className="absolute left-1/2 top-[18%] z-30 -translate-x-1/2 rounded-full px-3 py-1.5 text-[12px] font-bold"
      style={{ background: THEME.surface, border: `1px solid ${THEME.line}`, color: THEME.amber, opacity, boxShadow: '0 4px 12px rgba(26,26,26,0.1)' }}
    >
      {ms} ms
    </motion.div>
  );
}

function RealtimeStage({ p }: { p: MotionValue<number> }) {
  const splitGap = useTransform(p, [0.55, 0.62], [0, 1]);
  const leftX = useTransform(splitGap, [0, 1], [24, 0]);
  const rightX = useTransform(splitGap, [0, 1], [-24, 0]);
  const panesOpacity = useTransform(p, [0.5, 0.58], [0, 1]);
  const seamOpacity = useTransform(p, [0.55, 0.62], [0, 1]);
  // Maya's own column completes the drag at DRAG_END; Jordan's copy only
  // lands once the particle stream (which starts a touch later) finishes
  // crossing the seam - two distinct moments, not one shared flag.
  const leftSynced = useTransform(p, [DRAG_END - 0.01, DRAG_END + 0.01], [0, 1]);
  const rightSynced = useTransform(p, [0.94, 0.96], [0, 1]);
  const [leftIsSynced, setLeftIsSynced] = useState(false);
  const [rightIsSynced, setRightIsSynced] = useState(false);

  useMotionValueEvent(leftSynced, 'change', v => setLeftIsSynced(v > 0.5));
  useMotionValueEvent(rightSynced, 'change', v => setRightIsSynced(v > 0.5));

  return (
    <div className="absolute inset-0 flex flex-col" style={{ background: THEME.bg }}>
      <Headline p={p} />
      <motion.div className="relative mx-8 mt-8 flex flex-1 overflow-hidden rounded-2xl md:mx-16" style={{ opacity: panesOpacity, boxShadow: '0 30px 80px rgba(26,26,26,0.12)' }}>
        <motion.div className="relative w-1/2 overflow-hidden" style={{ x: leftX }}>
          <BoardWindow name="Maya" synced={leftIsSynced} dragProgress={p} />
        </motion.div>
        <motion.div className="relative w-px flex-shrink-0" style={{ background: THEME.amber, opacity: seamOpacity }} />
        <motion.div className="relative w-1/2 overflow-hidden" style={{ x: rightX }}>
          <BoardWindow name="Jordan" synced={rightIsSynced} showSyncFlash />
        </motion.div>
        <ParticleStream p={p} />
      </motion.div>
      <LatencyCounter p={p} />
    </div>
  );
}

// A single element that reads as the laptop's own macOS menu bar early on
// and the site's real nav by the end - two absolutely-stacked variants
// crossfaded and grown in height together, rather than trying to
// interpolate non-animatable CSS (justify-content, etc.) on one node.
function MorphingNav({ p }: { p: MotionValue<number> }) {
  const height = useTransform(p, [DIVE_END, MORPH_END], [22, 69]);
  const compactOpacity = useTransform(p, [DIVE_END, MORPH_END], [1, 0]);
  const realOpacity = useTransform(p, [DIVE_END, MORPH_END], [0, 1]);
  const bg = useTransform(p, [DIVE_END, MORPH_END], ['rgba(255,250,240,0.6)', 'rgba(248,244,234,0.97)']);
  // Invisible until the bezel wash (see DesktopDive) has already covered the
  // real, zoomed-in laptop screen - that screen has its own real macOS menu
  // bar baked into its content, and showing this layer any earlier doubles
  // it up visibly next to the real one instead of reading as one bar.
  const layerOpacity = useTransform(p, [0.39, 0.43], [0, 1]);

  return (
    <motion.div className="absolute left-0 top-0 z-40 w-full overflow-hidden" style={{ height, background: bg, opacity: layerOpacity, borderBottom: `1px solid ${THEME.line}` }}>
      <motion.div className="absolute inset-0 flex items-center justify-between px-3" style={{ opacity: compactOpacity }}>
        <div className="flex items-center gap-3 text-[11px] font-semibold" style={{ color: 'rgba(26,26,26,0.85)' }}>
          <span className="font-extrabold">Valex</span>
          {['File', 'Edit', 'View', 'Window', 'Help'].map(m => (
            <span key={m} className="font-medium" style={{ color: 'rgba(26,26,26,0.5)' }}>{m}</span>
          ))}
        </div>
      </motion.div>
      <motion.div className="absolute inset-0 flex items-center justify-between px-4 sm:px-8" style={{ opacity: realOpacity }}>
        <span className="text-xl font-extrabold uppercase tracking-tight" style={{ color: THEME.ink }}>VALEX</span>
        <span className="text-sm font-medium" style={{ color: THEME.muted }}>Features</span>
      </motion.div>
    </motion.div>
  );
}

function DesktopDive({ children }: { children: React.ReactNode }) {
  const sectionRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: sectionRef, offset: ['start start', 'end end'] });

  const heroScale = useTransform(scrollYProgress, [0, 0.3, DIVE_END], [1, 2.6, 5.2]);
  const heroOpacity = useTransform(scrollYProgress, [0.36, DIVE_END], [1, 0]);
  const dimOpacity = useTransform(scrollYProgress, [0, 0.12, 0.3], [0, 0.45, 0.45]);
  const glareOpacity = useTransform(scrollYProgress, [0.22, 0.4], [0, 0.9]);
  const glareX = useTransform(scrollYProgress, [0.22, 0.4], ['-20%', '120%']);
  const bezelFadeOpacity = useTransform(scrollYProgress, [0.28, DIVE_END], [0, 1]);

  // Finishes fading in slightly before heroOpacity finishes fading out
  // (both reaching full opacity within [0.4, DIVE_END]) so there's always
  // a fully-opaque layer on top - no gap where the sticky container's own
  // background would otherwise show through and read as a muddy flash.
  const flatAppOpacity = useTransform(scrollYProgress, [0.35, 0.42], [0, 1]);

  return (
    <section ref={sectionRef} className="relative" style={{ height: '400vh' }}>
      <div className="sticky top-0 h-screen w-full overflow-hidden" style={{ background: THEME.bg }}>
        {/* Layer A: the hero itself, pushed in toward the laptop screen.
            Nothing about DeskScene's own markup/styles changes - only this
            wrapper's transform does. */}
        <motion.div
          className="absolute inset-0"
          style={{ scale: heroScale, opacity: heroOpacity, transformOrigin: '50% 42%', willChange: 'transform, opacity' }}
        >
          {children}
          {/* Lights dim slightly - desk only, never the laptop screen area
              (same hole-mask trick the hover spotlight already uses). */}
          <motion.div
            className="pointer-events-none absolute inset-0"
            style={{
              opacity: dimOpacity,
              background: 'rgba(8,6,4,1)',
              maskImage: 'radial-gradient(ellipse 20% 30% at 49% 38%, transparent 0%, transparent 55%, black 100%)',
              WebkitMaskImage: 'radial-gradient(ellipse 20% 30% at 49% 38%, transparent 0%, transparent 55%, black 100%)',
            }}
          />
          {/* Glass glare sliding off diagonally as we push past the bezel */}
          <motion.div
            className="pointer-events-none absolute"
            style={{
              left: 0, top: 0, width: '60%', height: '140%',
              opacity: glareOpacity,
              x: glareX,
              background: 'linear-gradient(115deg, transparent 30%, rgba(255,255,255,0.35) 48%, transparent 66%)',
              transform: 'skewX(-18deg)',
            }}
          />
          {/* Bezel fade - a soft white wash that grows to fully obscure the
              photo right as we crossfade into the flat app layer below. */}
          <motion.div className="pointer-events-none absolute inset-0" style={{ opacity: bezelFadeOpacity, background: THEME.bg }} />
        </motion.div>

        {/* Layer B/C: the flat, always-sharp app content + realtime stage -
            crossfades in as the hero crossfades out. */}
        <motion.div className="absolute inset-0" style={{ opacity: flatAppOpacity, willChange: 'opacity' }}>
          <RealtimeStage p={scrollYProgress} />
        </motion.div>

        <MorphingNav p={scrollYProgress} />
      </div>
    </section>
  );
}

function MobileDive({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [played, setPlayed] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) setPlayed(true); },
      { threshold: 0.3 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      {children}
      <div ref={ref} className="px-5 py-14" style={{ background: THEME.bg }}>
        <h2 className="font-heading text-[2.2rem] font-extrabold leading-[1.05] tracking-tight" style={{ color: THEME.ink }}>
          Real-time.<br />
          <span style={{ color: THEME.amber }}>No refresh.</span>
        </h2>
        <p className="mt-3 text-[14px]" style={{ color: THEME.muted }}>
          Every change shows up for your whole team instantly.
        </p>

        <div className="mt-6 flex flex-col gap-5">
          <div className="h-[260px] overflow-hidden rounded-xl" style={{ boxShadow: '0 16px 40px rgba(26,26,26,0.12)' }}>
            <BoardWindow name="Maya" synced={played} />
          </div>
          <div className="h-[260px] overflow-hidden rounded-xl" style={{ boxShadow: '0 16px 40px rgba(26,26,26,0.12)' }}>
            <BoardWindow name="Jordan" synced={played} showSyncFlash={played} />
          </div>
        </div>
      </div>
    </>
  );
}

function ReducedMotionFallback({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <div className="px-8 py-16 md:px-16 md:py-24" style={{ background: THEME.bg }}>
        <h2 className="font-heading text-[2.4rem] font-extrabold leading-[1.05] tracking-tight md:text-[3.4rem]" style={{ color: THEME.ink }}>
          Real-time.<br />
          <span style={{ color: THEME.amber }}>No refresh.</span>
        </h2>
        <p className="mt-3 max-w-md text-[15px]" style={{ color: THEME.muted }}>
          Every change shows up for your whole team instantly.
        </p>
        <div className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-2">
          <div className="h-[320px] overflow-hidden rounded-xl" style={{ boxShadow: '0 16px 40px rgba(26,26,26,0.12)' }}>
            <BoardWindow name="Maya" synced />
          </div>
          <div className="h-[320px] overflow-hidden rounded-xl" style={{ boxShadow: '0 16px 40px rgba(26,26,26,0.12)' }}>
            <BoardWindow name="Jordan" synced />
          </div>
        </div>
      </div>
    </>
  );
}

export default function RealtimeDive({ children }: { children: React.ReactNode }) {
  const shouldReduceMotion = useReducedMotion();
  // `children` is DeskScene - a single, stateful, effect-heavy component
  // (timers, listeners, localStorage). It must only ever be mounted once,
  // so which variant wraps it is a single JS branch (matchMedia-gated), not
  // a CSS hidden/md:hidden dual-render - that pattern works for DeskScene's
  // own internal markup swaps, but would mount two full DeskScene instances
  // here if used at this level.
  const [isDesktop, setIsDesktop] = useState<boolean | null>(null);

  useEffect(() => {
    const mql = window.matchMedia('(min-width: 768px)');
    setIsDesktop(mql.matches);
    const handler = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    mql.addEventListener('change', handler);
    return () => mql.removeEventListener('change', handler);
  }, []);

  if (shouldReduceMotion) {
    return <div id="features"><ReducedMotionFallback>{children}</ReducedMotionFallback></div>;
  }

  // Defaults to the non-pinned mobile flow until width is confirmed - an
  // extra 400vh of pinned scroll space briefly shown to an actual mobile
  // visitor is a worse flash than the reverse.
  if (isDesktop) {
    return <div id="features"><DesktopDive>{children}</DesktopDive></div>;
  }
  return <div id="features"><MobileDive>{children}</MobileDive></div>;
}
