'use client';

import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2, MessageSquare, Clock } from 'lucide-react';
import { THEME } from './theme';

const BARS = [0.4, 0.65, 0.5, 0.8, 0.6, 0.9, 0.75];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const BAR_MAX_HEIGHT = 34;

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
          <div className="mb-1 text-[13px]" style={{ color: THEME.muted }}>Tasks completed this week</div>
          {/* Each bar needs its OWN fixed (non-percentage) height to scale
              from - a flex column with no explicit height has zero natural
              size, so an earlier version's scaleY had nothing to scale and
              every bar rendered invisible regardless of its target value. */}
          <div className="flex items-end gap-3" style={{ height: BAR_MAX_HEIGHT }}>
            {BARS.map((h, i) => (
              <motion.div
                key={i}
                className="flex-1 rounded-t-md"
                style={{ height: BAR_MAX_HEIGHT, background: THEME.amber, transformOrigin: 'bottom' }}
                initial={{ scaleY: 0 }}
                animate={{ scaleY: active ? h : 0 }}
                transition={{ delay: i * 0.06, duration: 0.6, ease: 'easeOut' }}
              />
            ))}
          </div>
          <div className="mt-1 flex gap-3">
            {DAYS.map(d => (
              <span key={d} className="flex-1 text-center text-[12px]" style={{ color: THEME.muted }}>{d}</span>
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
