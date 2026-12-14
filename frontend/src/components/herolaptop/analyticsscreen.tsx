'use client';

import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2, MessageSquare, Clock } from 'lucide-react';
import { THEME } from './theme';

// Real, varied day-to-day counts rather than evenly-close fractions - at a
// glance the chart should read as actual data, not a flat row of similar
// blocks.
const BAR_DATA = [
  { day: 'Mon', value: 3 },
  { day: 'Tue', value: 7 },
  { day: 'Wed', value: 5 },
  { day: 'Thu', value: 9 },
  { day: 'Fri', value: 6 },
  { day: 'Sat', value: 2 },
  { day: 'Sun', value: 4 },
];
const BAR_MAX_VALUE = Math.max(...BAR_DATA.map(d => d.value));
const BAR_MAX_HEIGHT = 48;
const BAR_WIDTH = 10;

const KPIS = [
  { label: 'Completion rate', target: 72, suffix: '%', delta: '+4% this week' },
  { label: 'Tasks done', target: 48, suffix: '', delta: 'this week' },
  { label: 'Focus hours', target: 185, suffix: '', delta: '+2.5h this week', divideBy: 10, unitSuffix: 'h' },
  { label: 'On-time rate', target: 91, suffix: '%', delta: '+3% this week' },
];

const ACTIVITY = [
  { icon: CheckCircle2, text: 'Sarah completed "Fix Safari layout bug"', time: '12m ago' },
  { icon: MessageSquare, text: 'Jordan commented on "Ship v1.2"', time: '34m ago' },
  { icon: Clock, text: 'Focus session completed (25m)', time: '1h ago' },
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

function KpiCard({ active, label, target, suffix, delta, divideBy, unitSuffix }: { active: boolean; label: string; target: number; suffix: string; delta: string; divideBy?: number; unitSuffix?: string }) {
  const raw = useCountUp(active, target);
  const display = divideBy ? (raw / divideBy).toFixed(1) : raw;
  return (
    <div className="p-3" style={{ background: THEME.surface, border: `1px solid ${THEME.line}`, borderRadius: 8, boxShadow: '0 2px 6px rgba(26,26,26,0.06)' }}>
      <div className="text-[13px]" style={{ color: THEME.muted }}>{label}</div>
      <div className="mt-0.5 text-[25px] font-extrabold tracking-tight" style={{ color: THEME.ink }}>
        {display}{unitSuffix ?? suffix}
      </div>
      <div className="mt-0.5 text-[12px] font-medium" style={{ color: THEME.amber }}>{delta}</div>
    </div>
  );
}

export default function AnalyticsScreen({ active }: { active: boolean }) {
  return (
    <div className="flex h-full w-full flex-col" style={{ background: THEME.bg, fontFamily: 'Inter, system-ui, sans-serif' }}>
      <div className="flex flex-1 flex-col gap-2 px-8 py-3.5">
        <div className="flex items-center justify-between">
          <div className="text-[22px] font-extrabold tracking-tight" style={{ color: THEME.ink }}>Analytics</div>
          <span className="rounded-full px-3 py-1 text-[12px] font-medium" style={{ border: `1px solid ${THEME.line}`, color: THEME.muted }}>Example data</span>
        </div>

        <div className="grid grid-cols-4 gap-3">
          {KPIS.map(kpi => (
            <KpiCard key={kpi.label} active={active} {...kpi} />
          ))}
        </div>

        <div className="p-2.5" style={{ background: THEME.surface, border: `1px solid ${THEME.line}`, borderRadius: 8, boxShadow: '0 2px 6px rgba(26,26,26,0.06)' }}>
          <div className="mb-1.5 text-[13px]" style={{ color: THEME.muted }}>Tasks completed this week</div>
          {/* Each bar needs its OWN fixed (non-percentage) height to scale
              from - a flex column with no explicit height has zero natural
              size, so an earlier version's scaleY had nothing to scale and
              every bar rendered invisible regardless of its target value.
              Each day gets its own flex-1 column so the bars stay evenly
              spaced edge to edge, but the bar itself is a fixed narrow
              width centered in that column - that's what gives "thin bars
              with gaps" instead of solid flex-1 blocks touching each other. */}
          <div className="flex items-end" style={{ height: BAR_MAX_HEIGHT }}>
            {BAR_DATA.map((d, i) => (
              <div key={d.day} className="flex flex-1 items-end justify-center">
                <motion.div
                  className="rounded-t-full"
                  style={{ width: BAR_WIDTH, height: BAR_MAX_HEIGHT, background: THEME.amber, transformOrigin: 'bottom' }}
                  initial={{ scaleY: 0 }}
                  animate={{ scaleY: active ? d.value / BAR_MAX_VALUE : 0 }}
                  transition={{ delay: i * 0.08, duration: 0.6, ease: 'easeOut' }}
                />
              </div>
            ))}
          </div>
          {/* Light baseline - a thin axis line the bars visually sit on */}
          <div className="mt-1" style={{ height: 1, background: THEME.line }} />
          <div className="mt-1 flex">
            {BAR_DATA.map(d => (
              <span key={d.day} className="flex-1 text-center text-[12px]" style={{ color: THEME.muted }}>{d.day}</span>
            ))}
          </div>
        </div>

        <div className="flex-1 p-2.5" style={{ background: THEME.surface, border: `1px solid ${THEME.line}`, borderRadius: 8, boxShadow: '0 2px 6px rgba(26,26,26,0.06)' }}>
          <div className="mb-1 text-[13px]" style={{ color: THEME.muted }}>Recent activity</div>
          <div className="space-y-1">
            {ACTIVITY.map(item => (
              <div key={item.text} className="flex items-center gap-2.5">
                <item.icon size={15} style={{ color: THEME.amber }} />
                <span className="flex-1 truncate text-[15px]" style={{ color: THEME.ink }}>{item.text}</span>
                <span className="flex-shrink-0 text-[12px]" style={{ color: THEME.muted }}>{item.time}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
