'use client';

import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2, MessageSquare, Clock, UserPlus } from 'lucide-react';
import AppChrome from './appchrome';
import { THEME } from './theme';

const BARS = [0.4, 0.65, 0.5, 0.8, 0.6, 0.9, 0.75];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const LINE_POINTS = [20, 35, 30, 55, 48, 70, 65, 82];

const KPIS = [
  { label: 'Completion rate', target: 72, suffix: '%', delta: '+4% this week' },
  { label: 'Tasks done', target: 48, suffix: '', delta: 'this week' },
  { label: 'Focus hours', target: 185, suffix: '', delta: '+2.5h this week', divideBy: 10, unitSuffix: 'h' },
  { label: 'On-time rate', target: 91, suffix: '%', delta: '+3% this week' },
];

const ACTIVITY = [
  { icon: CheckCircle2, text: "Sarah completed “Fix Safari layout bug”", time: '12m ago' },
  { icon: MessageSquare, text: "Jordan commented on “Ship v1.2”", time: '34m ago' },
  { icon: Clock, text: 'Focus session completed (25m)', time: '1h ago' },
  { icon: UserPlus, text: 'Maya joined Product Launch', time: '2h ago' },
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
    <div className="rounded-xl p-4" style={{ background: THEME.surface, border: `1px solid ${THEME.line}` }}>
      <div className="text-[12px]" style={{ color: THEME.muted }}>{label}</div>
      <div className="mt-1.5 text-[26px] font-extrabold tracking-tight" style={{ color: THEME.ink }}>
        {display}{unitSuffix ?? suffix}
      </div>
      <div className="mt-1 text-[11px] font-medium" style={{ color: THEME.amber }}>{delta}</div>
    </div>
  );
}

export default function AnalyticsScreen({ active }: { active: boolean }) {
  const linePath = LINE_POINTS.map((v, i) => `${i === 0 ? 'M' : 'L'} ${i * 60} ${100 - v}`).join(' ');

  return (
    <div className="flex h-full w-full flex-col" style={{ background: THEME.bg, fontFamily: 'Inter, system-ui, sans-serif' }}>
      <AppChrome />
      <div className="flex flex-1 flex-col gap-4 px-8 py-5">
        <div className="flex items-center justify-between">
          <div className="text-[19px] font-extrabold tracking-tight" style={{ color: THEME.ink }}>Analytics</div>
          <span className="rounded-full px-3 py-1 text-[11px] font-medium" style={{ border: `1px solid ${THEME.line}`, color: THEME.muted }}>Example data</span>
        </div>

        <div className="grid grid-cols-4 gap-3.5">
          {KPIS.map(kpi => (
            <KpiCard key={kpi.label} active={active} {...kpi} />
          ))}
        </div>

        <div className="flex flex-1 gap-3.5">
          <div className="flex-[1.4] rounded-xl p-4" style={{ background: THEME.surface, border: `1px solid ${THEME.line}` }}>
            <div className="mb-3 text-[12px]" style={{ color: THEME.muted }}>Tasks completed this week</div>
            <div className="flex h-[88px] items-end gap-2.5">
              {BARS.map((h, i) => (
                <div key={i} className="flex flex-1 flex-col items-center gap-1.5">
                  <motion.div
                    className="w-full rounded-t-sm"
                    style={{ background: THEME.amber, transformOrigin: 'bottom' }}
                    initial={{ scaleY: 0 }}
                    animate={{ scaleY: active ? h : 0 }}
                    transition={{ delay: i * 0.06, duration: 0.6, ease: 'easeOut' }}
                  />
                  <span className="text-[10px]" style={{ color: THEME.muted }}>{DAYS[i]}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex-1 rounded-xl p-4" style={{ background: THEME.surface, border: `1px solid ${THEME.line}` }}>
            <div className="mb-3 text-[12px]" style={{ color: THEME.muted }}>Focus time trend</div>
            <svg viewBox="0 0 420 110" className="h-[88px] w-full" preserveAspectRatio="none">
              <motion.path
                d={linePath}
                fill="none"
                stroke={THEME.amber}
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ filter: 'drop-shadow(0 0 4px rgba(232,168,85,0.5))' }}
                initial={{ pathLength: 0 }}
                animate={{ pathLength: active ? 1 : 0 }}
                transition={{ duration: 1.4, ease: 'easeInOut' }}
              />
            </svg>
          </div>
        </div>

        <div className="rounded-xl p-4" style={{ background: THEME.surface, border: `1px solid ${THEME.line}` }}>
          <div className="mb-2.5 text-[12px]" style={{ color: THEME.muted }}>Recent activity</div>
          <div className="space-y-2">
            {ACTIVITY.map(item => (
              <div key={item.text} className="flex items-center gap-2.5">
                <item.icon size={14} style={{ color: THEME.amber }} />
                <span className="flex-1 truncate text-[13px]" style={{ color: THEME.ink }}>{item.text}</span>
                <span className="flex-shrink-0 text-[11px]" style={{ color: THEME.muted }}>{item.time}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
