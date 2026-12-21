'use client';

import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Check, Pause, Plus, SkipForward } from 'lucide-react';
import { THEME } from '@/components/herolaptop/theme';

const WINDOW_BG = '#F7F3EC';
const WINDOW_SHADOW = '0 20px 40px rgba(0,0,0,0.35)';

function Pill({ children, tone }: { children: React.ReactNode; tone: 'amberSoft' | 'peach' | 'gray' | 'outline' }) {
  if (tone === 'outline') {
    return (
      <span className="rounded-full px-2.5 py-1 text-[11px] font-medium" style={{ border: `1px solid ${THEME.line}`, color: THEME.muted }}>
        {children}
      </span>
    );
  }
  const bg = tone === 'amberSoft' ? THEME.amberSoft : tone === 'peach' ? THEME.pastel.peach : THEME.pastel.gray;
  const ink = tone === 'amberSoft' ? THEME.amber : tone === 'peach' ? THEME.pastelInk.peach : THEME.muted;
  return (
    <span className="rounded-full px-2.5 py-1 text-[11px] font-semibold capitalize" style={{ background: bg, color: ink }}>
      {children}
    </span>
  );
}

// ---- Window content, one per tile - gated on `active` so nothing runs
// its own timer while offscreen, and shows a static final frame under
// reduced motion instead of looping. ----

const FOCUS_TOTAL_SECONDS = 25 * 60;
const FOCUS_SESSION = { current: 2, total: 4 };
const UP_NEXT = [
  { title: 'Write release notes', est: '20m' },
  { title: 'Reply to design review', est: '10m' },
];

function FocusWindow({ active }: { active: boolean }) {
  const [secondsLeft, setSecondsLeft] = useState(FOCUS_TOTAL_SECONDS - 180);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setSecondsLeft(s => (s <= 0 ? FOCUS_TOTAL_SECONDS : s - 1)), 1000);
    return () => clearInterval(id);
  }, [active]);

  const size = 168;
  const stroke = 8;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const progress = 1 - secondsLeft / FOCUS_TOTAL_SECONDS;
  const mm = Math.floor(secondsLeft / 60);
  const ss = secondsLeft % 60;

  return (
    <div className="flex h-full flex-col items-center justify-center gap-4" style={{ fontFamily: 'Inter, system-ui, sans-serif' }}>
      <div className="flex flex-col items-center gap-2">
        <div className="flex items-center gap-1.5">
          {Array.from({ length: FOCUS_SESSION.total }).map((_, i) => (
            <span
              key={i}
              className="h-1.5 w-1.5 rounded-full"
              style={{ background: i < FOCUS_SESSION.current ? THEME.amber : THEME.line }}
            />
          ))}
        </div>
        <span className="text-[12px] font-medium" style={{ color: THEME.muted }}>
          Session {FOCUS_SESSION.current} of {FOCUS_SESSION.total}
        </span>
      </div>

      {/* Ring + centered time, stacked via CSS grid (both children share
          the same grid cell) rather than position:absolute. */}
      <div className="grid" style={{ width: size, height: size }}>
        <svg viewBox={`0 0 ${size} ${size}`} className="h-full w-full -rotate-90" style={{ gridArea: '1 / 1' }}>
          <circle cx={size / 2} cy={size / 2} r={r} stroke={THEME.line} strokeWidth={stroke} fill="none" />
          <motion.circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={THEME.amber}
            strokeWidth={stroke}
            fill="none"
            strokeLinecap="round"
            style={{ strokeDasharray: c }}
            animate={{ strokeDashoffset: c * (1 - progress) }}
            transition={{ duration: 1, ease: 'linear' }}
          />
        </svg>
        <div className="flex items-center justify-center" style={{ gridArea: '1 / 1' }}>
          <span className="font-mono text-[28px] font-bold tabular-nums" style={{ color: THEME.ink }}>
            {mm}:{String(ss).padStart(2, '0')}
          </span>
        </div>
      </div>

      <div className="w-full max-w-[260px] rounded-lg p-3 text-center" style={{ background: THEME.surface, border: `1px solid ${THEME.line}` }}>
        <div className="text-[14px] font-semibold" style={{ color: THEME.ink }}>Fix mobile nav overflow</div>
        <div className="mt-2 flex items-center justify-center gap-1.5">
          <Pill tone="amberSoft">Product Launch</Pill>
          <Pill tone="peach">High</Pill>
        </div>
      </div>

      <div className="flex items-center gap-4">
        <div className="flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-bold" style={{ background: THEME.amber, color: '#fff' }}>
          <Pause size={13} className="fill-current" /> Pause
        </div>
        <div className="flex items-center gap-1.5 rounded-full border px-4 py-2 text-[13px] font-semibold" style={{ borderColor: THEME.line, color: THEME.muted }}>
          <SkipForward size={13} /> Skip
        </div>
      </div>

      <div className="w-full max-w-[260px]">
        <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide" style={{ color: THEME.muted }}>Up next</div>
        <div className="flex flex-col gap-1.5">
          {UP_NEXT.map(task => (
            <div
              key={task.title}
              className="flex items-center justify-between rounded-md px-2.5 py-1.5"
              style={{ background: THEME.surface, border: `1px solid ${THEME.line}` }}
            >
              <span className="truncate text-[12px] font-medium" style={{ color: THEME.ink }}>{task.title}</span>
              <span className="flex-shrink-0 text-[11px]" style={{ color: THEME.muted }}>{task.est}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

const NOTE_ROWS = [
  { label: 'Today', active: true },
  { label: 'Sprint retro', active: false },
  { label: 'Ideas', active: false },
  { label: 'Standup notes', active: false },
  { label: 'Launch checklist', active: false },
];

const NOTE_STATIC_LINES = ['Ship the mobile nav fix today', '[x] Reply to design review'];
const NOTE_TYPED_LINE = 'Ask Sarah about API limits';

function NotesWindow({ active }: { active: boolean }) {
  const [text, setText] = useState('');

  useEffect(() => {
    if (!active) { setText(''); return; }
    let cancelled = false;
    let i = 0;
    let typeTimer: ReturnType<typeof setTimeout>;
    const typeNext = () => {
      if (cancelled) return;
      i += 1;
      setText(NOTE_TYPED_LINE.slice(0, i));
      if (i < NOTE_TYPED_LINE.length) typeTimer = setTimeout(typeNext, 42);
    };
    const start = setTimeout(typeNext, 400);
    return () => { cancelled = true; clearTimeout(start); clearTimeout(typeTimer); };
  }, [active]);

  return (
    <div className="flex h-full items-stretch gap-4" style={{ fontFamily: 'Inter, system-ui, sans-serif' }}>
      <div className="flex w-[140px] flex-shrink-0 flex-col gap-1.5">
        {NOTE_ROWS.map(row => (
          <div
            key={row.label}
            className="rounded-md px-2.5 py-2 text-[12px] font-medium"
            style={row.active
              ? { background: THEME.amberSoft, color: THEME.ink, border: `1px solid ${THEME.line}` }
              : { background: THEME.surface, color: THEME.muted, border: `1px solid ${THEME.line}` }}
          >
            {row.label}
          </div>
        ))}
      </div>
      <div className="min-h-[96px] flex-1 rounded-lg p-3.5" style={{ background: THEME.surface, border: `1px solid ${THEME.line}` }}>
        <div className="text-[14px] font-semibold" style={{ color: THEME.ink }}>Today</div>
        <div className="mt-2 flex flex-col gap-1.5 text-[13px] leading-relaxed" style={{ color: THEME.ink }}>
          <div>{NOTE_STATIC_LINES[0]}</div>
          <div className="flex items-center gap-1.5">
            <span
              className="flex h-3.5 w-3.5 flex-shrink-0 items-center justify-center rounded-[4px]"
              style={{ background: THEME.amber }}
            >
              <Check size={10} className="text-white" strokeWidth={3} />
            </span>
            <span style={{ color: THEME.muted, textDecoration: 'line-through' }}>Reply to design review</span>
          </div>
          <div>
            {text}
            <motion.span
              className="ml-0.5 inline-block"
              style={{ width: 2, height: 13, background: THEME.ink, verticalAlign: 'text-bottom' }}
              animate={active ? { opacity: [1, 1, 0, 0] } : { opacity: 1 }}
              transition={{ duration: 0.9, repeat: Infinity, times: [0, 0.5, 0.5, 1] }}
            />
          </div>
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

function AiWindow({ active }: { active: boolean }) {
  const shouldReduceMotion = useReducedMotion();
  return (
    <div className="flex h-full flex-col justify-center gap-3" style={{ fontFamily: 'Inter, system-ui, sans-serif' }}>
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-full px-3.5 py-2 text-[13px] font-medium" style={{ background: THEME.amberSoft, color: THEME.ink }}>
          {AI_PROMPT}
        </div>
      </div>
      <div className="flex flex-col gap-2">
        {AI_SUBTASKS.map((task, i) => (
          <motion.div
            key={task.title}
            initial={shouldReduceMotion ? false : { opacity: 0, y: -6 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.4 }}
            transition={{ duration: 0.3, delay: i * 0.25 }}
            className="flex items-center justify-between rounded-lg px-3.5"
            style={{ height: 40, background: THEME.surface, border: `1px solid ${THEME.line}` }}
          >
            <span className="text-[13px] font-medium" style={{ color: THEME.ink }}>{task.title}</span>
            <Pill tone="gray">{task.est}</Pill>
          </motion.div>
        ))}
      </div>
      <div className="flex items-center justify-between">
        <span className="text-[12px]" style={{ color: THEME.muted }}>3 tasks &middot; 2h total</span>
        <div className="flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[12px] font-bold" style={{ background: THEME.amber, color: '#fff' }}>
          <Plus size={13} /> Add all to board
        </div>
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
    <div className="rounded-lg p-3" style={{ background: THEME.surface, border: `1px solid ${THEME.line}` }}>
      <div className="text-[12px]" style={{ color: THEME.muted }}>{label}</div>
      <div className="mt-1 text-[24px] font-extrabold tracking-tight" style={{ color: THEME.ink }}>{value}{suffix}</div>
    </div>
  );
}

const CHART_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const CHART_VALUES = [3, 9, 5, 10, 7, 3, 6];
const CHART_MAX = Math.max(...CHART_VALUES);
const BAR_MAX_HEIGHT = 150;

function AnalyticsWindow({ active }: { active: boolean }) {
  return (
    <div className="flex h-full flex-col gap-4" style={{ fontFamily: 'Inter, system-ui, sans-serif' }}>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {KPIS.map((kpi, i) => (
          <motion.div
            key={kpi.label}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, delay: i * 0.06 }}
          >
            <KpiCard active={active} {...kpi} />
          </motion.div>
        ))}
      </div>

      <div className="flex-1 rounded-lg p-4" style={{ background: THEME.surface, border: `1px solid ${THEME.line}` }}>
        <div className="flex items-center justify-between">
          <span className="text-[13px] font-medium" style={{ color: THEME.muted }}>Tasks completed this week</span>
          <Pill tone="outline">Example data</Pill>
        </div>
        {/* Each bar gets its own fixed pixel height to scale from, not a
            percentage of an auto-sized ancestor - that's what keeps the
            growth animation (and the bars themselves) actually visible. */}
        <div className="mt-4 flex items-end justify-between gap-2" style={{ height: BAR_MAX_HEIGHT }}>
          {CHART_VALUES.map((v, i) => (
            <div key={CHART_DAYS[i]} className="flex flex-col items-center gap-2">
              <motion.div
                className="rounded-t-md"
                style={{ width: 28, height: BAR_MAX_HEIGHT * (v / CHART_MAX), background: THEME.amber, transformOrigin: 'bottom' }}
                initial={{ scaleY: 0 }}
                animate={{ scaleY: active ? 1 : 0.04 }}
                transition={{ delay: i * 0.06, duration: 0.5, ease: 'easeOut' }}
              />
              <span className="text-[12px]" style={{ color: THEME.muted }}>{CHART_DAYS[i]}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---- Tile shell: headline + muted line in normal flow, then a cream app
// window below - no absolute positioning, no gradients, no clipping, no
// object cut-out (the window content speaks for itself). ----

interface TileProps {
  index: number;
  headline: string;
  sub: string;
  className?: string;
  children: React.ReactNode;
}

function Tile({ index, headline, sub, className = '', children }: TileProps) {
  const shouldReduceMotion = useReducedMotion();
  return (
    <motion.div
      className={`flex flex-col rounded-[20px] border border-[rgba(255,255,255,0.08)] bg-[#15130f] p-8 motion-safe:transition-colors motion-safe:duration-150 hover:border-[rgba(255,255,255,0.14)] ${className}`}
      initial={shouldReduceMotion ? false : { opacity: 0, y: 12 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.3 }}
      transition={{ duration: 0.5, delay: index * 0.08 }}
      whileHover={{ y: -2 }}
    >
      <h3 className="truncate font-heading text-[22px] font-semibold text-white">{headline}</h3>
      <p className="mt-1 truncate text-[15px]" style={{ color: 'rgba(255,255,255,0.6)' }}>{sub}</p>

      <div
        className="mt-6 flex-1 rounded-[14px] p-5"
        style={{ background: WINDOW_BG, border: '1px solid rgba(0,0,0,0.06)', boxShadow: WINDOW_SHADOW }}
      >
        {children}
      </div>
    </motion.div>
  );
}

// "Everything else on the desk" - the bento grid between Real-time and
// Built with. Each tile pairs a headline with a real, fully-visible
// light-theme app window - gated on `active` (IntersectionObserver on the
// whole section) so nothing loops offscreen.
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

        <div className="grid grid-cols-1 gap-6 md:grid-cols-12">
          <Tile index={0} headline="Stay in the zone" sub="25-minute sessions, tied to the task you're on." className="md:col-span-5 md:row-span-2">
            <FocusWindow active={active} />
          </Tile>

          <Tile index={1} headline="Capture it before it's gone" sub="A place for the half-formed idea." className="md:col-span-7 md:min-h-[360px]">
            <NotesWindow active={active} />
          </Tile>

          <Tile index={2} headline="Let AI handle the busywork" sub="Ask for a breakdown, get real estimates." className="md:col-span-7 md:min-h-[360px]">
            <AiWindow active={active} />
          </Tile>

          <Tile index={3} headline="See where time goes" sub="Completion, focus hours and on-time rate." className="md:col-span-12 md:min-h-[420px]">
            <AnalyticsWindow active={active} />
          </Tile>
        </div>
      </div>
    </section>
  );
}
