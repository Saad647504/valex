'use client';

import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Clock, StickyNote, Sparkles, BarChart3 } from 'lucide-react';

const PAGE1_AMBER = '#d9a55b';

// ---- Live, zoomed-in detail per tile - each gated on `active` so nothing
// runs its own timer while the section is offscreen or reduced motion wants
// a static final frame instead. ----

const FOCUS_TOTAL_SECONDS = 25 * 60;
const FOCUS_TASK = 'Design onboarding flow';

function FocusRing({ active }: { active: boolean }) {
  const [secondsLeft, setSecondsLeft] = useState(FOCUS_TOTAL_SECONDS);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setSecondsLeft(s => (s <= 0 ? FOCUS_TOTAL_SECONDS : s - 1)), 1000);
    return () => clearInterval(id);
  }, [active]);

  const pct = secondsLeft / FOCUS_TOTAL_SECONDS;
  const r = 52;
  const c = 2 * Math.PI * r;
  const mm = Math.floor(secondsLeft / 60);
  const ss = secondsLeft % 60;

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3">
      <div className="relative flex items-center justify-center" style={{ width: 128, height: 128 }}>
        <svg width={128} height={128} viewBox="0 0 128 128" className="-rotate-90">
          <circle cx={64} cy={64} r={r} stroke="rgba(239,230,214,0.08)" strokeWidth={8} fill="none" />
          <motion.circle
            cx={64}
            cy={64}
            r={r}
            stroke={PAGE1_AMBER}
            strokeWidth={8}
            fill="none"
            strokeLinecap="round"
            style={{ strokeDasharray: c }}
            animate={{ strokeDashoffset: c * (1 - pct) }}
            transition={{ duration: 1, ease: 'linear' }}
          />
        </svg>
        <div className="absolute text-xl font-bold tabular-nums text-page1-ink">
          {mm}:{String(ss).padStart(2, '0')}
        </div>
      </div>
      <div className="text-sm text-page1-muted">{FOCUS_TASK}</div>
    </div>
  );
}

const NOTE_LINES = ['Ask Sarah about API limits', 'Check Figma for new icons', 'Book the demo room'];

function NotesSticky({ active }: { active: boolean }) {
  const [lineIndex, setLineIndex] = useState(0);
  const [text, setText] = useState(active ? '' : NOTE_LINES[0]);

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
    <div className="flex flex-1 items-center justify-center">
      <div
        className="w-full max-w-[220px] rounded-md px-4 py-4"
        style={{ background: '#f3dd6a', color: '#4a3f14', transform: 'rotate(-3deg)', boxShadow: '0 10px 24px rgba(0,0,0,0.35)' }}
      >
        <div className="text-[13px] font-medium leading-snug">
          {text}
          <motion.span
            className="ml-0.5 inline-block"
            style={{ width: 2, height: 13, background: '#4a3f14', verticalAlign: 'text-bottom' }}
            animate={active ? { opacity: [1, 1, 0, 0] } : { opacity: 0 }}
            transition={{ duration: 0.9, repeat: Infinity, times: [0, 0.5, 0.5, 1] }}
          />
        </div>
      </div>
    </div>
  );
}

const AI_TITLE = 'Launch checklist';
const AI_SUBTASKS = [
  { title: 'Write docs', est: '1h' },
  { title: 'QA pass', est: '45m' },
  { title: 'Deploy', est: '15m' },
];

function AiSubtasks({ active }: { active: boolean }) {
  const [count, setCount] = useState(active ? 0 : AI_SUBTASKS.length);
  useEffect(() => {
    if (!active) { setCount(AI_SUBTASKS.length); return; }
    setCount(0);
    const id = setInterval(() => setCount(c => (c >= AI_SUBTASKS.length ? 0 : c + 1)), 850);
    return () => clearInterval(id);
  }, [active]);

  return (
    <div className="flex flex-1 flex-col justify-center gap-2.5">
      <div className="text-sm font-semibold text-page1-ink">{AI_TITLE}</div>
      <div className="flex flex-col gap-1.5">
        {AI_SUBTASKS.map((task, i) => (
          <motion.div
            key={task.title}
            animate={{ opacity: i < count ? 1 : 0, x: i < count ? 0 : -8 }}
            transition={{ duration: 0.3 }}
            className="flex items-center justify-between rounded-md px-2.5 py-1.5 text-xs"
            style={{ background: 'rgba(217,165,91,0.08)' }}
          >
            <span className="text-page1-ink">{task.title}</span>
            <span className="text-page1-muted">{task.est}</span>
          </motion.div>
        ))}
      </div>
    </div>
  );
}

const CHART_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
const CHART_HEIGHTS = [38, 72, 54, 90, 64];

function AnalyticsBars({ active }: { active: boolean }) {
  const [grown, setGrown] = useState(!active);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    if (!active) { setGrown(true); return; }
    setGrown(false);
    const cycle = () => {
      setGrown(false);
      timers.current.push(setTimeout(() => setGrown(true), 150));
    };
    cycle();
    const id = setInterval(cycle, 3400);
    return () => { clearInterval(id); timers.current.forEach(clearTimeout); };
  }, [active]);

  return (
    <div className="flex flex-1 flex-col justify-end gap-3">
      <div className="text-[10px] uppercase tracking-wide text-page1-muted">Example data</div>
      <div className="flex h-24 items-end gap-4 px-1">
        {CHART_HEIGHTS.map((h, i) => (
          <div key={CHART_DAYS[i]} className="flex flex-1 flex-col items-center gap-1.5">
            <div className="flex h-full w-full items-end">
              {/* Fixed full-height bar, scaled via transform (not the
                  `height` property) so growth is a transform-only
                  animation - origin bottom so it reads as "growing up". */}
              <motion.div
                className="w-full rounded-t-sm"
                style={{ background: PAGE1_AMBER, height: `${h}%`, transformOrigin: 'bottom' }}
                animate={{ scaleY: grown ? 1 : 0.04 }}
                transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
              />
            </div>
            <span className="text-[10px] text-page1-muted">{CHART_DAYS[i]}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---- Tile shell ----

interface TileProps {
  index: number;
  icon: React.ElementType;
  label: string;
  headline: string;
  className?: string;
  children: React.ReactNode;
}

function Tile({ index, icon: Icon, label, headline, className = '', children }: TileProps) {
  const shouldReduceMotion = useReducedMotion();
  return (
    <motion.div
      className={`flex flex-col rounded-xl border border-page1-line bg-page1-surface p-5 motion-safe:transition-colors motion-safe:duration-150 hover:border-page1-amber/40 ${className}`}
      initial={shouldReduceMotion ? false : { opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.3 }}
      transition={{ type: 'spring', stiffness: 300, damping: 28, delay: index * 0.1 }}
      whileHover={{ y: -4 }}
    >
      <div className="flex items-center gap-2 text-page1-muted">
        <Icon className="h-4 w-4" style={{ color: PAGE1_AMBER }} />
        <span className="text-xs font-semibold uppercase tracking-wide">{label}</span>
      </div>
      <div className="mt-2 font-heading text-base font-bold text-page1-ink">{headline}</div>
      <div className="mt-4 flex flex-1">{children}</div>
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

        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 md:auto-rows-[180px]">
          <Tile index={0} icon={Clock} label="Focus" headline="Stay in the zone" className="md:row-span-2">
            <FocusRing active={active} />
          </Tile>
          <Tile index={1} icon={StickyNote} label="Notes" headline="Capture it before it's gone">
            <NotesSticky active={active} />
          </Tile>
          <Tile index={2} icon={Sparkles} label="AI" headline="Let AI handle the busywork">
            <AiSubtasks active={active} />
          </Tile>
          <Tile index={3} icon={BarChart3} label="Analytics" headline="See where time goes" className="md:col-span-2">
            <AnalyticsBars active={active} />
          </Tile>
        </div>
      </div>
    </section>
  );
}
