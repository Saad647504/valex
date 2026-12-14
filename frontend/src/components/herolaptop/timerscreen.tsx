'use client';

import { useEffect, useState } from 'react';
import { Pause, SkipForward } from 'lucide-react';
import { THEME } from './theme';

const SESSION_SECONDS = 25 * 60;
const RADIUS = 104;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const UP_NEXT = [
  { title: 'Write release notes', priority: 'low', est: '25m' },
  { title: 'Review PR #42', priority: 'medium', est: '15m' },
  { title: 'Update changelog', priority: 'low', est: '10m' },
];

function formatTime(totalSeconds: number) {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

export default function TimerScreen({ active }: { active: boolean }) {
  const [secondsLeft, setSecondsLeft] = useState(SESSION_SECONDS - 312);

  useEffect(() => {
    if (!active) return;
    const interval = setInterval(() => {
      setSecondsLeft(prev => (prev <= 1 ? SESSION_SECONDS : prev - 1));
    }, 1000);
    return () => clearInterval(interval);
  }, [active]);

  const progress = 1 - secondsLeft / SESSION_SECONDS;

  return (
    <div className="flex h-full w-full flex-col" style={{ background: THEME.bg, fontFamily: 'Inter, system-ui, sans-serif' }}>
      <div className="flex flex-1 items-center gap-8 px-9 py-6">
        {/* Ring + controls */}
        <div className="flex flex-1 flex-col items-center justify-center">
          <div className="relative" style={{ width: 232, height: 232 }}>
            <svg viewBox="0 0 232 232" className="h-full w-full -rotate-90">
              <defs>
                <linearGradient id="timerGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#f0b65c" />
                  <stop offset="100%" stopColor={THEME.amber} />
                </linearGradient>
              </defs>
              <circle cx="116" cy="116" r={RADIUS} fill="none" stroke={THEME.line} strokeWidth="12" />
              <circle
                cx="116"
                cy="116"
                r={RADIUS}
                fill="none"
                stroke="url(#timerGrad)"
                strokeWidth="12"
                strokeLinecap="round"
                strokeDasharray={CIRCUMFERENCE}
                strokeDashoffset={CIRCUMFERENCE * (1 - progress)}
                style={{ transition: 'stroke-dashoffset 1s linear', filter: 'drop-shadow(0 0 5px rgba(217,140,63,0.35))' }}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1">
              <div className="font-mono text-[46px] font-bold tabular-nums tracking-tight" style={{ color: THEME.ink }}>
                {formatTime(secondsLeft)}
              </div>
              <div className="text-[16px]" style={{ color: THEME.muted }}>Focus session</div>
            </div>
          </div>

          <div className="mt-6 text-center">
            <div className="text-[21px] font-semibold" style={{ color: THEME.ink }}>Fix mobile nav overflow</div>
            <div className="mt-2 inline-flex items-center rounded-full px-3 py-1 text-[14px] font-medium" style={{ background: THEME.amberSoft, color: THEME.amber }}>
              Product Launch
            </div>
          </div>

          <div className="mt-6 flex items-center gap-3">
            <div className="flex items-center gap-2 rounded-full px-5 py-2.5 text-[16px] font-bold" style={{ background: THEME.amber, color: '#fff' }}>
              <Pause size={17} className="fill-current" /> Pause
            </div>
            <div className="flex items-center gap-2 rounded-full border px-5 py-2.5 text-[16px] font-semibold" style={{ borderColor: THEME.line, color: THEME.muted }}>
              <SkipForward size={17} /> Skip
            </div>
          </div>

          <div className="mt-5 flex items-center gap-2.5">
            {[true, true, false, false].map((done, i) => (
              <span
                key={i}
                className="h-2.5 w-2.5 rounded-full"
                style={done ? { background: THEME.amber } : { border: `1.5px solid ${THEME.line}` }}
              />
            ))}
          </div>
        </div>

        {/* Today + Up next */}
        <div className="flex h-full w-[310px] flex-shrink-0 flex-col gap-5 py-2">
          <div className="p-5" style={{ background: THEME.surface, border: `1px solid ${THEME.line}`, borderRadius: 8, boxShadow: '0 2px 6px rgba(26,26,26,0.06)' }}>
            <div className="text-[14px] font-semibold uppercase tracking-wide" style={{ color: THEME.muted }}>Today</div>
            <div className="mt-3.5 space-y-3">
              {[
                ['Focus time', '2h 15m'],
                ['Sessions', '3'],
                ['Streak', '5 days'],
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between">
                  <span className="text-[16px]" style={{ color: THEME.muted }}>{label}</span>
                  <span className="text-[19px] font-bold" style={{ color: THEME.ink }}>{value}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex-1 p-5" style={{ background: THEME.surface, border: `1px solid ${THEME.line}`, borderRadius: 8, boxShadow: '0 2px 6px rgba(26,26,26,0.06)' }}>
            <div className="text-[14px] font-semibold uppercase tracking-wide" style={{ color: THEME.muted }}>Up next</div>
            <div className="mt-3.5 space-y-3.5">
              {UP_NEXT.map(task => (
                <div key={task.title} className="flex items-center gap-2.5">
                  <span className="h-2 w-2 flex-shrink-0 rounded-full" style={{ background: THEME.priority[task.priority] }} />
                  <span className="flex-1 truncate text-[16px]" style={{ color: THEME.ink }}>{task.title}</span>
                  <span className="flex-shrink-0 text-[14px]" style={{ color: THEME.muted }}>{task.est}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
