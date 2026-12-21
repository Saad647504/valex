'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { motion, useReducedMotion } from 'framer-motion';
import { Pause, SkipForward, Sparkles } from 'lucide-react';
import { THEME } from '@/components/herolaptop/theme';
import headphones from '@/images/headphonesfinal.png';
import stickynote from '@/images/stickynotefinal.png';
import coffee from '@/images/coffeecupfinal.png';
import tablet from '@/images/tabletfinal.png';

// The light "peek into the app" panel fades to transparent at its own
// edges (not a hard rectangle) so it reads as a glimpse of a real screen
// glowing through the dark tile, not a pasted-in card.
const PEEK_FADE = 'radial-gradient(ellipse 94% 88% at 50% 42%, black 58%, transparent 100%)';

function Avatar({ initials, size = 18 }: { initials: string; size?: number }) {
  return (
    <span
      className="flex flex-shrink-0 items-center justify-center rounded-full font-bold text-white"
      style={{ width: size, height: size, fontSize: size * 0.42, background: THEME.amber }}
    >
      {initials}
    </span>
  );
}

function Pill({ children, tone }: { children: React.ReactNode; tone: 'amberSoft' | 'peach' }) {
  const bg = tone === 'amberSoft' ? THEME.amberSoft : THEME.pastel.peach;
  const ink = tone === 'amberSoft' ? THEME.amber : THEME.pastelInk.peach;
  return (
    <span className="rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize" style={{ background: bg, color: ink }}>
      {children}
    </span>
  );
}

// ---- Live app-peek content, one per tile - gated on `active` so nothing
// runs its own timer while the section is offscreen or reduced motion wants
// a static final frame instead. ----

const FOCUS_TOTAL_SECONDS = 25 * 60;

function FocusPeek({ active }: { active: boolean }) {
  const [secondsLeft, setSecondsLeft] = useState(FOCUS_TOTAL_SECONDS - 180);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setSecondsLeft(s => (s <= 0 ? FOCUS_TOTAL_SECONDS : s - 1)), 1000);
    return () => clearInterval(id);
  }, [active]);

  const r = 46;
  const c = 2 * Math.PI * r;
  const progress = 1 - secondsLeft / FOCUS_TOTAL_SECONDS;
  const mm = Math.floor(secondsLeft / 60);
  const ss = secondsLeft % 60;

  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 px-6" style={{ fontFamily: 'Inter, system-ui, sans-serif' }}>
      <div className="relative" style={{ width: 116, height: 116 }}>
        <svg viewBox="0 0 116 116" className="h-full w-full -rotate-90">
          <circle cx={58} cy={58} r={r} stroke={THEME.line} strokeWidth={8} fill="none" />
          <circle
            cx={58}
            cy={58}
            r={r}
            stroke={THEME.amber}
            strokeWidth={8}
            fill="none"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={c * (1 - progress)}
            style={{ transition: 'stroke-dashoffset 1s linear' }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-mono text-[22px] font-bold tabular-nums" style={{ color: THEME.ink }}>
            {mm}:{String(ss).padStart(2, '0')}
          </span>
        </div>
      </div>

      <div className="w-full max-w-[220px] rounded-lg p-2.5 text-center" style={{ background: THEME.surface, border: `1px solid ${THEME.line}`, boxShadow: '0 2px 6px rgba(26,26,26,0.08)' }}>
        <div className="text-[13px] font-semibold" style={{ color: THEME.ink }}>Fix mobile nav overflow</div>
        <div className="mt-1.5 flex items-center justify-center gap-1.5">
          <Pill tone="amberSoft">Product Launch</Pill>
          <Pill tone="peach">high</Pill>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <div className="flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-bold" style={{ background: THEME.amber, color: '#fff' }}>
          <Pause size={12} className="fill-current" /> Pause
        </div>
        <div className="flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[12px] font-semibold" style={{ borderColor: THEME.line, color: THEME.muted }}>
          <SkipForward size={12} /> Skip
        </div>
      </div>
    </div>
  );
}

const NOTE_LINES = ['Ask Sarah about API limits', 'Check Figma for new icons', 'Book the demo room'];

function NotesPeek({ active }: { active: boolean }) {
  const [lineIndex, setLineIndex] = useState(0);
  const [text, setText] = useState(NOTE_LINES[0]);

  useEffect(() => {
    if (!active) { setText(NOTE_LINES[0]); setLineIndex(0); return; }
    let cancelled = false;
    let i = 0;
    const full = NOTE_LINES[lineIndex];
    setText('');
    let typeTimer: ReturnType<typeof setTimeout>;
    let holdTimer: ReturnType<typeof setTimeout>;
    const typeNext = () => {
      if (cancelled) return;
      i += 1;
      setText(full.slice(0, i));
      if (i < full.length) typeTimer = setTimeout(typeNext, 42);
      else holdTimer = setTimeout(() => { if (!cancelled) setLineIndex(p => (p + 1) % NOTE_LINES.length); }, 1300);
    };
    const start = setTimeout(typeNext, 250);
    return () => { cancelled = true; clearTimeout(start); clearTimeout(typeTimer); clearTimeout(holdTimer); };
  }, [active, lineIndex]);

  return (
    <div className="flex h-full items-center gap-3 px-6" style={{ fontFamily: 'Inter, system-ui, sans-serif' }}>
      <div className="flex w-[36%] flex-shrink-0 flex-col gap-1.5">
        <div className="rounded-md px-2 py-1.5 text-[10px] font-medium" style={{ background: THEME.amberSoft, color: THEME.ink, border: `1px solid ${THEME.line}` }}>
          Today
        </div>
        <div className="rounded-md px-2 py-1.5 text-[10px] font-medium" style={{ background: THEME.surface, color: THEME.muted, border: `1px solid ${THEME.line}` }}>
          Sprint retro
        </div>
        <div className="rounded-md px-2 py-1.5 text-[10px] font-medium" style={{ background: THEME.surface, color: THEME.muted, border: `1px solid ${THEME.line}` }}>
          Ideas
        </div>
      </div>
      <div className="min-h-[76px] flex-1 rounded-lg p-3" style={{ background: THEME.surface, border: `1px solid ${THEME.line}`, boxShadow: '0 2px 6px rgba(26,26,26,0.08)' }}>
        <div className="text-[12px] leading-snug" style={{ color: THEME.ink }}>
          {text}
          <motion.span
            className="ml-0.5 inline-block"
            style={{ width: 2, height: 12, background: THEME.ink, verticalAlign: 'text-bottom' }}
            animate={active ? { opacity: [1, 1, 0, 0] } : { opacity: 1 }}
            transition={{ duration: 0.9, repeat: Infinity, times: [0, 0.5, 0.5, 1] }}
          />
        </div>
      </div>
    </div>
  );
}

const AI_PROMPT = 'Break down: launch checklist';
const AI_SUBTASKS = [
  { title: 'Write docs', est: '1h' },
  { title: 'QA pass', est: '45m' },
  { title: 'Deploy', est: '15m' },
];

function AiPeek({ active }: { active: boolean }) {
  const [count, setCount] = useState(AI_SUBTASKS.length);
  useEffect(() => {
    if (!active) { setCount(AI_SUBTASKS.length); return; }
    setCount(0);
    const id = setInterval(() => setCount(c => (c >= AI_SUBTASKS.length ? 0 : c + 1)), 800);
    return () => clearInterval(id);
  }, [active]);

  return (
    <div className="flex h-full flex-col justify-center gap-2 px-6" style={{ fontFamily: 'Inter, system-ui, sans-serif' }}>
      <div className="flex justify-end">
        <div className="flex max-w-[85%] items-center gap-1.5 rounded-xl rounded-br-sm px-3 py-1.5 text-[11px]" style={{ background: THEME.amberSoft, color: THEME.ink }}>
          <Sparkles size={11} style={{ color: THEME.amber }} />
          {AI_PROMPT}
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        {AI_SUBTASKS.map((task, i) => (
          <motion.div
            key={task.title}
            animate={{ opacity: i < count ? 1 : 0, x: i < count ? 0 : -8 }}
            transition={{ duration: 0.3 }}
            className="flex items-center justify-between rounded-lg px-2.5 py-1.5"
            style={{ background: THEME.surface, border: `1px solid ${THEME.line}` }}
          >
            <span className="text-[12px] font-medium" style={{ color: THEME.ink }}>{task.title}</span>
            <span className="rounded-full px-2 py-0.5 text-[10px] font-semibold" style={{ background: THEME.pastel.gray, color: THEME.muted }}>{task.est}</span>
          </motion.div>
        ))}
      </div>
    </div>
  );
}

const KPIS = [
  { label: 'Completion', target: 72, suffix: '%' },
  { label: 'Tasks done', target: 48, suffix: '' },
  { label: 'Focus hrs', target: 18, suffix: 'h' },
  { label: 'On-time', target: 91, suffix: '%' },
];

function useCountUp(active: boolean, target: number, duration = 1200) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (!active) { setValue(0); return; }
    let raf: number;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      setValue(Math.round(target * (1 - Math.pow(1 - t, 3))));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active, target, duration]);
  return value;
}

function KpiCard({ active, label, target, suffix }: { active: boolean; label: string; target: number; suffix: string }) {
  const value = useCountUp(active, target);
  return (
    <div className="rounded-lg px-3 py-2" style={{ background: THEME.surface, border: `1px solid ${THEME.line}` }}>
      <div className="text-[10px]" style={{ color: THEME.muted }}>{label}</div>
      <div className="mt-0.5 text-[20px] font-extrabold tracking-tight" style={{ color: THEME.ink }}>{value}{suffix}</div>
    </div>
  );
}

const CHART_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const CHART_VALUES = [3, 7, 5, 9, 6, 2, 4];
const CHART_MAX = Math.max(...CHART_VALUES);
const BAR_AREA_PX = 56;

function AnalyticsPeek({ active }: { active: boolean }) {
  return (
    <div className="flex h-full flex-col justify-center gap-3 px-8" style={{ fontFamily: 'Inter, system-ui, sans-serif' }}>
      <div className="flex items-center justify-between">
        <div className="grid flex-1 grid-cols-4 gap-3">
          {KPIS.map(kpi => <KpiCard key={kpi.label} active={active} {...kpi} />)}
        </div>
      </div>

      <div className="rounded-lg p-3" style={{ background: THEME.surface, border: `1px solid ${THEME.line}` }}>
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-[11px]" style={{ color: THEME.muted }}>Tasks completed this week</span>
          <span className="rounded-full px-2 py-0.5 text-[10px] font-medium" style={{ border: `1px solid ${THEME.line}`, color: THEME.muted }}>Example data</span>
        </div>
        {/* Each bar gets its own fixed pixel height to scale from (not a
            percentage of an auto-height ancestor) - that's what makes the
            growth animation reliable. */}
        <div className="flex items-end gap-2.5" style={{ height: BAR_AREA_PX }}>
          {CHART_VALUES.map((v, i) => (
            <div key={CHART_DAYS[i]} className="flex flex-1 items-end justify-center">
              <motion.div
                className="w-full max-w-[18px] rounded-t-sm"
                style={{ background: THEME.amber, height: BAR_AREA_PX * (v / CHART_MAX), transformOrigin: 'bottom' }}
                initial={{ scaleY: 0 }}
                animate={{ scaleY: active ? 1 : 0.05 }}
                transition={{ delay: i * 0.06, duration: 0.5, ease: 'easeOut' }}
              />
            </div>
          ))}
        </div>
        <div className="mt-1 flex gap-2.5">
          {CHART_DAYS.map(d => (
            <span key={d} className="flex-1 text-center text-[10px]" style={{ color: THEME.muted }}>{d}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---- Tile shell: real desk-object photo bleeding off a corner + a
// light "app peek" panel that fades at the tile's own edges + a caption
// over a bottom gradient. ----

interface TileProps {
  index: number;
  object: { src: typeof headphones; corner: 'tl' | 'tr' | 'bl' | 'br'; size: number; rotate: number };
  headline: string;
  sub: string;
  className?: string;
  children: React.ReactNode;
}

const CORNER_STYLE: Record<TileProps['object']['corner'], React.CSSProperties> = {
  tl: { top: -18, left: -18 },
  tr: { top: -18, right: -18 },
  bl: { bottom: -18, left: -18 },
  br: { bottom: -18, right: -18 },
};

function Tile({ index, object, headline, sub, className = '', children }: TileProps) {
  const shouldReduceMotion = useReducedMotion();
  return (
    <motion.div
      className={`group relative overflow-hidden rounded-xl border border-page1-line bg-page1-surface motion-safe:transition-colors motion-safe:duration-150 hover:border-page1-amber/40 ${className}`}
      initial={shouldReduceMotion ? false : { opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.3 }}
      transition={{ type: 'spring', stiffness: 300, damping: 28, delay: index * 0.1 }}
      whileHover={{ y: -4 }}
    >
      {/* Warm inner glow at the top edge */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 z-0 h-20"
        style={{ background: 'linear-gradient(to bottom, rgba(217,165,91,0.12), transparent)' }}
      />

      {/* The light app-peek panel, fading to transparent at the tile's own edges */}
      <div
        className="absolute inset-0 z-0"
        style={{ background: THEME.bg, maskImage: PEEK_FADE, WebkitMaskImage: PEEK_FADE }}
      >
        {children}
      </div>

      {/* The real desk-object photo, bleeding off one corner */}
      <div
        className="pointer-events-none absolute z-10 motion-safe:transition-transform motion-safe:duration-300 group-hover:-translate-y-1.5"
        style={{ ...CORNER_STYLE[object.corner], width: object.size, height: object.size, transform: `rotate(${object.rotate}deg)` }}
      >
        <Image src={object.src} alt="" fill className="object-contain drop-shadow-[0_8px_16px_rgba(0,0,0,0.5)]" quality={90} sizes="160px" />
      </div>

      {/* Caption, bottom-left, over a dark gradient so it stays readable
          regardless of what the light peek behind it looks like. */}
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 z-20 px-5 pb-4 pt-10"
        style={{ background: 'linear-gradient(to top, rgba(0,0,0,0.82), rgba(0,0,0,0.35) 60%, transparent 100%)' }}
      >
        <h3 className="font-heading text-2xl font-semibold text-page1-ink">{headline}</h3>
        <p className="mt-1 text-base text-page1-muted">{sub}</p>
      </div>
    </motion.div>
  );
}

// "Everything else on the desk" - the bento grid between Real-time and
// Built with. Each tile shows ONE zoomed-in live detail (never a full app
// screen - that's what the hero laptop already shows), gated on `active`
// (IntersectionObserver on the whole section) so nothing loops offscreen.
export default function FeaturesBento() {
  const shouldReduceMotion = useReducedMotion();
  const sectionRef = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.1 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const active = inView && !shouldReduceMotion;

  return (
    <section id="features-bento" ref={sectionRef} className="bg-page1-bg px-6 py-20 md:py-28">
      <div className="mx-auto max-w-5xl">
        <div className="mb-10 text-center md:mb-14">
          <h2 className="font-heading text-2xl font-extrabold tracking-tight text-page1-ink md:text-4xl">
            Everything else on the desk
          </h2>
          <p className="mt-2 text-sm text-page1-muted md:text-base">Each object is a tool. Here&apos;s what they do.</p>
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 md:grid-rows-[260px_260px_300px]">
          <Tile
            index={0}
            object={{ src: headphones, corner: 'tr', size: 112, rotate: 14 }}
            headline="Stay in the zone"
            sub="25-minute sessions, tied to the task you're on."
            className="h-[260px] md:row-span-2 md:h-auto"
          >
            <FocusPeek active={active} />
          </Tile>

          <Tile
            index={1}
            object={{ src: stickynote, corner: 'br', size: 78, rotate: -8 }}
            headline="Capture it before it's gone"
            sub="A place for the half-formed idea that isn't a task yet."
            className="h-[260px]"
          >
            <NotesPeek active={active} />
          </Tile>

          <Tile
            index={2}
            object={{ src: coffee, corner: 'tr', size: 82, rotate: 8 }}
            headline="Let AI handle the busywork"
            sub="Ask for a breakdown, get tasks with real estimates."
            className="h-[260px]"
          >
            <AiPeek active={active} />
          </Tile>

          <Tile
            index={3}
            object={{ src: tablet, corner: 'bl', size: 128, rotate: -6 }}
            headline="See where time goes"
            sub="Completion, focus hours and on-time rate, at a glance."
            className="h-[300px] md:col-span-2 md:h-auto"
          >
            <AnalyticsPeek active={active} />
          </Tile>
        </div>
      </div>
    </section>
  );
}
