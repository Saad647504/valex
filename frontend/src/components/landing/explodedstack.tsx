'use client';

import { useEffect, useRef, useState } from 'react';
import { motion, useScroll, useTransform, useSpring, useReducedMotion, type MotionValue } from 'framer-motion';

const PAGE1 = {
  bg: '#000000',
  surface: '#17140f',
  line: '#2a251f',
  ink: '#efe6d6',
  muted: '#a89a86',
  amber: '#d9a55b',
};

interface LayerDef {
  key: string;
  label: string;
  tech: string;
  render: (active: boolean) => React.ReactNode;
}

// ---- Live content widgets - one per layer, each gated on `active` so
// nothing runs its own interval while the section is offscreen or reduced
// motion wants a static final frame instead. ----

const BOARD_COLS = ['To Do', 'Doing', 'Done'];
const BOARD_CHIP_COLORS = ['#e4defa', '#fdf0c4', '#d9f2e3'];

function MiniBoard({ active }: { active: boolean }) {
  const [col, setCol] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setCol(c => (c + 1) % BOARD_COLS.length), 1400);
    return () => clearInterval(id);
  }, [active]);

  return (
    <div className="flex h-full w-full items-center justify-center gap-3 px-6">
      {BOARD_COLS.map((name, i) => (
        <div key={name} className="flex h-full flex-1 flex-col gap-1.5 rounded-md p-2" style={{ background: 'rgba(255,255,255,0.35)', border: '1px solid rgba(26,26,26,0.08)' }}>
          <div className="text-[9px] font-semibold uppercase tracking-wide" style={{ color: '#746b5e' }}>{name}</div>
          <div className="flex flex-1 flex-col gap-1">
            {i === 0 && col !== 0 && <div className="h-2.5 w-3/4 rounded-sm" style={{ background: BOARD_CHIP_COLORS[1] }} />}
            {i === col && (
              <motion.div
                layout={active}
                transition={{ type: 'spring', stiffness: 300, damping: 26 }}
                className="h-2.5 w-3/4 rounded-sm"
                style={{ background: BOARD_CHIP_COLORS[col] }}
              />
            )}
            {i === 2 && <div className="h-2.5 w-1/2 rounded-sm" style={{ background: BOARD_CHIP_COLORS[2] }} />}
          </div>
        </div>
      ))}
    </div>
  );
}

const STREAM_LINES = ['card:moved', 'user:joined', 'task:updated', 'presence:update'];

function EventStream({ active }: { active: boolean }) {
  const lines = [...STREAM_LINES, ...STREAM_LINES, ...STREAM_LINES];
  return (
    <div className="relative h-full w-full overflow-hidden px-6 py-3" style={{ fontFamily: 'var(--font-geist-mono, monospace)' }}>
      <motion.div
        className="flex flex-col gap-2"
        animate={active ? { y: ['0%', '-50%'] } : { y: '0%' }}
        transition={active ? { duration: 6, repeat: Infinity, ease: 'linear' } : { duration: 0 }}
      >
        {lines.map((line, i) => (
          <div key={i} className="text-[11px]" style={{ color: i % 4 === 0 ? PAGE1.amber : 'rgba(239,230,214,0.6)' }}>
            {line}
          </div>
        ))}
      </motion.div>
    </div>
  );
}

const SERVER_LINES = ['POST /api/tasks 201', 'PATCH /api/tasks/42 200', 'socket broadcast → room:product-launch'];

function ServerLog({ active }: { active: boolean }) {
  const [visible, setVisible] = useState<string[]>(SERVER_LINES);
  const indexRef = useRef(0);
  useEffect(() => {
    if (!active) { setVisible(SERVER_LINES); return; }
    const id = setInterval(() => {
      indexRef.current += 1;
      const next = SERVER_LINES[indexRef.current % SERVER_LINES.length];
      setVisible(prev => [...prev.slice(-2), next]);
    }, 1200);
    return () => clearInterval(id);
  }, [active]);

  return (
    <div className="flex h-full w-full flex-col justify-center gap-1.5 px-6" style={{ fontFamily: 'var(--font-geist-mono, monospace)' }}>
      {visible.map((line, i) => (
        <motion.div
          key={`${line}-${i}`}
          initial={active ? { opacity: 0, y: 6 } : false}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="text-[11px]"
          style={{ color: 'rgba(239,230,214,0.7)' }}
        >
          <span style={{ color: '#6fae7a' }}>$</span> {line}
        </motion.div>
      ))}
    </div>
  );
}

const TABLE_ROWS = [
  { id: '41', title: 'Ship v1.2', status: 'Done' },
  { id: '42', title: 'Refactor auth', status: 'In Progress' },
  { id: '43', title: 'Design onboarding', status: 'To Do' },
];

function DataTable({ active }: { active: boolean }) {
  const [count, setCount] = useState(TABLE_ROWS.length);
  useEffect(() => {
    if (!active) { setCount(TABLE_ROWS.length); return; }
    setCount(0);
    const id = setInterval(() => {
      setCount(c => (c >= TABLE_ROWS.length ? 0 : c + 1));
    }, 900);
    return () => clearInterval(id);
  }, [active]);

  return (
    <div className="flex h-full w-full flex-col justify-center gap-1 px-8">
      <div className="grid grid-cols-[2.5rem_1fr_6rem] gap-2 text-[9px] font-semibold uppercase tracking-wide" style={{ color: PAGE1.muted }}>
        <span>id</span><span>title</span><span>status</span>
      </div>
      {TABLE_ROWS.map((row, i) => (
        <motion.div
          key={row.id}
          animate={{ opacity: i < count ? 1 : 0, x: i < count ? 0 : -8 }}
          transition={{ duration: 0.3 }}
          className="grid grid-cols-[2.5rem_1fr_6rem] gap-2 rounded-sm px-1.5 py-1 text-[10px]"
          style={{ background: 'rgba(255,255,255,0.35)', color: '#3a3326' }}
        >
          <span>{row.id}</span><span>{row.title}</span><span>{row.status}</span>
        </motion.div>
      ))}
    </div>
  );
}

const LAYERS: LayerDef[] = [
  { key: 'interface', label: 'Interface', tech: 'Next.js · TypeScript', render: active => <MiniBoard active={active} /> },
  { key: 'realtime', label: 'Real-time', tech: 'Socket.IO', render: active => <EventStream active={active} /> },
  { key: 'server', label: 'Server', tech: 'Node.js · Express', render: active => <ServerLog active={active} /> },
  { key: 'data', label: 'Data', tech: 'PostgreSQL · Prisma', render: active => <DataTable active={active} /> },
];

const LAYER_W = 'min(1180px, 86vw)';
const LAYER_H = 190;
const LAYER_GAP_PX = 150; // local z-separation per layer once fully exploded
const REST_GAP_PX = 14; // tiny resting offset so the stacked plates still read as 4 distinct sheets at progress 0

// Final, fully-separated vertical screen slot for each layer's side label -
// evenly spaced top to bottom of the viewport.
const LABEL_SLOTS_VH = [16, 38, 60, 82];

function GridBackground() {
  return (
    <div
      className="pointer-events-none absolute inset-0"
      style={{
        opacity: 0.5,
        backgroundImage:
          'linear-gradient(rgba(217,165,91,0.07) 1px, transparent 1px), linear-gradient(90deg, rgba(217,165,91,0.07) 1px, transparent 1px)',
        backgroundSize: '56px 56px',
      }}
    />
  );
}

function Layer({
  layer,
  index,
  separate,
  pulse,
  active,
}: {
  layer: LayerDef;
  index: number;
  separate: MotionValue<number>;
  pulse: MotionValue<number>;
  active: boolean;
}) {
  const z = useTransform(separate, [0, 1], [index * REST_GAP_PX, index * LAYER_GAP_PX]);
  const flashStart = 0.6 + index * 0.03;
  const flashBack = 0.9 - index * 0.03;
  const flashOpacity = useTransform(
    pulse,
    [flashStart - 0.02, flashStart, flashStart + 0.02, flashBack - 0.02, flashBack, flashBack + 0.02],
    [0, 0.85, 0, 0, 0.85, 0]
  );

  return (
    <motion.div
      className="absolute left-1/2 top-1/2 overflow-hidden rounded-2xl"
      style={{
        width: LAYER_W,
        height: LAYER_H,
        x: '-50%',
        y: '-50%',
        z,
        transformStyle: 'preserve-3d',
        background: 'linear-gradient(155deg, #fffdf6 0%, #f3ecdd 100%)',
        border: '1px solid rgba(26,20,10,0.12)',
        boxShadow: '0 40px 70px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.6)',
      }}
    >
      {/* Content counter-rotates the stack's own rotateX/rotateZ so it
          always reads flat and legible to the viewer, regardless of how
          tilted the plate itself looks - see the report for the exact
          composition math (this is the inverse of the stack's transform). */}
      <div
        className="absolute inset-0"
        style={{ transform: 'rotateZ(30deg) rotateX(-55deg)', transformStyle: 'preserve-3d' }}
      >
        {layer.render(active)}
      </div>
      {/* The amber pulse flashing through this plate as the light sweeps past */}
      <motion.div
        className="pointer-events-none absolute inset-0"
        style={{ opacity: flashOpacity, background: 'radial-gradient(ellipse 70% 100% at 50% 50%, rgba(217,165,91,0.9) 0%, transparent 75%)' }}
      />
    </motion.div>
  );
}

function SideLabel({ layer, index, separate }: { layer: LayerDef; index: number; separate: MotionValue<number> }) {
  const topVh = useTransform(separate, [0, 1], [48, LABEL_SLOTS_VH[index]]);
  const opacity = useTransform(separate, [Math.max(0, index * 0.18 - 0.05), index * 0.18 + 0.12], [0, 1]);
  const topStyle = useTransform(topVh, v => `${v}vh`);
  return (
    <motion.div
      className="pointer-events-none absolute left-6 md:left-14 z-10 -translate-y-1/2"
      style={{ top: topStyle, opacity }}
    >
      <div className="font-heading text-2xl font-extrabold tracking-tight md:text-4xl" style={{ color: PAGE1.ink }}>
        {layer.label}
      </div>
      <div className="mt-1 text-xs md:text-sm" style={{ color: PAGE1.muted }}>{layer.tech}</div>
    </motion.div>
  );
}

function TravelingBeam({ pulse }: { pulse: MotionValue<number> }) {
  const topPx = useTransform(pulse, v => {
    const startVh = LABEL_SLOTS_VH[0];
    const endVh = LABEL_SLOTS_VH[LABEL_SLOTS_VH.length - 1];
    const vh = startVh + (endVh - startVh) * v;
    return `${vh}vh`;
  });
  return (
    <motion.div
      className="pointer-events-none absolute left-1/2 z-10 h-24 w-[3px] -translate-x-1/2 rounded-full"
      style={{ top: topPx, background: `linear-gradient(to bottom, transparent, ${PAGE1.amber}, transparent)`, boxShadow: `0 0 24px 4px ${PAGE1.amber}` }}
    />
  );
}

function useIsDesktop() {
  const [desktop, setDesktop] = useState(true);
  useEffect(() => {
    const mql = window.matchMedia('(min-width: 768px)');
    setDesktop(mql.matches);
    const handler = (e: MediaQueryListEvent) => setDesktop(e.matches);
    mql.addEventListener('change', handler);
    return () => mql.removeEventListener('change', handler);
  }, []);
  return desktop;
}

function DesktopStack({ active }: { active: boolean }) {
  const sectionRef = useRef<HTMLDivElement>(null);
  const shouldReduceMotion = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: sectionRef, offset: ['start start', 'end end'] });
  const smoothed = useSpring(scrollYProgress, { stiffness: 100, damping: 30, mass: 0.5 });
  const progress = shouldReduceMotion ? scrollYProgress : smoothed;

  const separate = useTransform(progress, [0, 0.6], [0, 1], { clamp: true });
  const pulse = useTransform(progress, [0.6, 0.75, 0.9], [0, 1, 0], { clamp: true });

  // Reduced motion: render the fully-separated final state, no scroll
  // sequence - a plain motion value fixed at 1/0 rather than tracking scroll.
  const finalSeparate = useTransform(() => 1);
  const finalPulse = useTransform(() => 0);

  return (
    <section ref={sectionRef} className="relative" style={{ height: '250vh', background: PAGE1.bg }}>
      <div className="sticky top-0 h-screen w-full overflow-hidden">
        <GridBackground />
        <div className="absolute inset-x-0 top-12 z-10 text-center">
          <div className="font-heading text-3xl font-extrabold tracking-tight md:text-5xl" style={{ color: PAGE1.ink }}>Built with</div>
          <div className="mt-2 text-sm md:text-base" style={{ color: PAGE1.muted }}>A real full-stack app, not a mockup.</div>
        </div>

        {LAYERS.map((layer, i) => (
          <SideLabel key={layer.key} layer={layer} index={i} separate={shouldReduceMotion ? finalSeparate : separate} />
        ))}
        {!shouldReduceMotion && <TravelingBeam pulse={pulse} />}

        <div className="absolute inset-0 flex items-center justify-center" style={{ perspective: 2200 }}>
          <div className="relative" style={{ transformStyle: 'preserve-3d', transform: 'rotateX(55deg) rotateZ(-30deg)' }}>
            {LAYERS.map((layer, i) => (
              <Layer
                key={layer.key}
                layer={layer}
                index={i}
                separate={shouldReduceMotion ? finalSeparate : separate}
                pulse={shouldReduceMotion ? finalPulse : pulse}
                active={active && !shouldReduceMotion}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function MobileStack({ active }: { active: boolean }) {
  return (
    <section className="relative px-5 py-16" style={{ background: PAGE1.bg }}>
      <div className="text-center">
        <div className="font-heading text-3xl font-extrabold tracking-tight" style={{ color: PAGE1.ink }}>Built with</div>
        <div className="mt-2 text-sm" style={{ color: PAGE1.muted }}>A real full-stack app, not a mockup.</div>
      </div>
      <div className="mt-10 flex flex-col gap-6">
        {LAYERS.map(layer => (
          <div key={layer.key}>
            <div className="mb-2">
              <div className="text-lg font-extrabold" style={{ color: PAGE1.ink }}>{layer.label}</div>
              <div className="text-xs" style={{ color: PAGE1.muted }}>{layer.tech}</div>
            </div>
            <div
              className="overflow-hidden rounded-2xl"
              style={{ height: 150, background: 'linear-gradient(155deg, #fffdf6 0%, #f3ecdd 100%)', border: '1px solid rgba(26,20,10,0.12)', boxShadow: '0 12px 30px rgba(0,0,0,0.35)' }}
            >
              {layer.render(active)}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

// "Built with" -> "The exploded stack": a section-local scroll sequence
// (desktop) that pulls 4 isometric layers apart as you scroll through it,
// each showing real, looping content. The sticky stage here is the only
// sticky element on the page (see the handoff) - it's scoped entirely to
// this section's own `sectionRef` target, so it can't affect the hero or
// page 1's normal scroll.
export default function ExplodedStack() {
  const desktop = useIsDesktop();
  const wrapRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(true);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => setActive(entry.isIntersecting), { threshold: 0 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={wrapRef} id="built-with">
      {desktop ? <DesktopStack active={active} /> : <MobileStack active={active} />}
    </div>
  );
}
