'use client';

import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Pause, SkipForward, Plus } from 'lucide-react';
import { THEME } from './theme';

const SESSION_SECONDS = 25 * 60;
const RADIUS = 104;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const CENTER = 116;
const TICK_COUNT = 48;

const UP_NEXT = [
  { title: 'Write release notes', priority: 'low', est: '25m' },
  { title: 'Review PR #42', priority: 'medium', est: '15m' },
  { title: 'Update changelog', priority: 'low', est: '10m' },
];

// A week of focus-hours, trending up - just enough points for the sparkline
// to read as a real trend rather than a straight or random line.
const SPARKLINE_DATA = [1.5, 2, 1.8, 2.6, 2.2, 3, 2.8];

const PRIORITY_PASTEL_BG: Record<string, string> = { high: THEME.pastel.peach, medium: THEME.pastel.yellow, low: THEME.pastel.mint };
const PRIORITY_PASTEL_INK: Record<string, string> = { high: THEME.pastelInk.peach, medium: THEME.pastelInk.yellow, low: THEME.pastelInk.mint };

function formatTime(totalSeconds: number) {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

function Sparkline({ data }: { data: number[] }) {
  const w = 72;
  const h = 26;
  const pad = 2;
  const max = Math.max(...data);
  const min = Math.min(...data);
  const range = max - min || 1;
  const stepX = (w - pad * 2) / (data.length - 1);
  const points = data
    .map((v, i) => {
      const x = pad + i * stepX;
      const y = pad + (1 - (v - min) / range) * (h - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="overflow-visible">
      <polyline points={points} fill="none" stroke={THEME.amber} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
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

  // The tip dot's position in the circle's own (unrotated) coordinate
  // space - the parent <svg> is rotated -90deg in CSS so the ring itself
  // starts at 12 o'clock, and that same transform carries this dot along
  // for free, so it never has to be computed in rotated/screen space.
  const tipAngle = progress * Math.PI * 2;
  const tipX = CENTER + RADIUS * Math.cos(tipAngle);
  const tipY = CENTER + RADIUS * Math.sin(tipAngle);

  return (
    <div className="flex h-full w-full flex-col" style={{ background: THEME.bg, fontFamily: 'Inter, system-ui, sans-serif' }}>
      <div className="flex flex-1 items-center gap-8 px-9 py-3">
        {/* Ring + controls */}
        <div className="flex flex-1 flex-col items-center justify-center">
          <div className="relative" style={{ width: 232, height: 232 }}>
            <svg viewBox="0 0 232 232" className="h-full w-full -rotate-90">
              <defs>
                <linearGradient id="timerGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#f0b65c" />
                  <stop offset="100%" stopColor={THEME.amber} />
                </linearGradient>
                <filter id="tipGlow" x="-150%" y="-150%" width="400%" height="400%">
                  <feGaussianBlur stdDeviation="3.2" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>

              {/* Faint tick marks - a quiet dial-like texture around the
                  ring, every 4th one slightly longer to read as "hours". */}
              {Array.from({ length: TICK_COUNT }).map((_, i) => {
                const a = (i / TICK_COUNT) * Math.PI * 2;
                const major = i % 4 === 0;
                const r1 = 88;
                const r2 = major ? 95 : 92;
                return (
                  <line
                    key={i}
                    x1={CENTER + r1 * Math.cos(a)}
                    y1={CENTER + r1 * Math.sin(a)}
                    x2={CENTER + r2 * Math.cos(a)}
                    y2={CENTER + r2 * Math.sin(a)}
                    stroke={THEME.line}
                    strokeWidth={major ? 1.5 : 1}
                  />
                );
              })}

              <circle cx={CENTER} cy={CENTER} r={RADIUS} fill="none" stroke={THEME.line} strokeWidth="12" />
              <circle
                cx={CENTER}
                cy={CENTER}
                r={RADIUS}
                fill="none"
                stroke="url(#timerGrad)"
                strokeWidth="12"
                strokeLinecap="round"
                strokeDasharray={CIRCUMFERENCE}
                strokeDashoffset={CIRCUMFERENCE * (1 - progress)}
                style={{ transition: 'stroke-dashoffset 1s linear', filter: 'drop-shadow(0 0 5px rgba(217,140,63,0.35))' }}
              />
              {/* Glowing tip dot - the one ambient animation on the ring,
                  a gentle pulse rather than anything that competes with the
                  numbers in the center. */}
              <motion.circle
                cx={tipX}
                cy={tipY}
                r={6}
                fill="#fff"
                filter="url(#tipGlow)"
                style={{ transformOrigin: `${tipX}px ${tipY}px` }}
                animate={{ opacity: [0.7, 1, 0.7], scale: [0.9, 1.2, 0.9] }}
                transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1">
              <div className="font-mono text-[46px] font-bold tabular-nums tracking-tight" style={{ color: THEME.ink }}>
                {formatTime(secondsLeft)}
              </div>
              <div className="text-[16px]" style={{ color: THEME.muted }}>Focus session</div>
            </div>
          </div>

          <div className="mt-3 w-full max-w-[300px] p-2 text-center" style={{ background: THEME.surface, border: `1px solid ${THEME.line}`, borderRadius: 8, boxShadow: '0 2px 6px rgba(26,26,26,0.06)' }}>
            <div className="text-[18px] font-semibold" style={{ color: THEME.ink }}>Fix mobile nav overflow</div>
            <div className="mt-1.5 flex items-center justify-center gap-2">
              <span className="inline-flex items-center rounded-full px-3 py-1 text-[13px] font-medium" style={{ background: THEME.amberSoft, color: THEME.amber }}>
                Product Launch
              </span>
              <span
                className="inline-flex items-center rounded-full px-3 py-1 text-[12px] font-semibold capitalize"
                style={{ background: PRIORITY_PASTEL_BG.high, color: PRIORITY_PASTEL_INK.high }}
              >
                high
              </span>
            </div>
          </div>

          <div className="mt-4 flex items-center gap-3">
            <div className="flex items-center gap-2 rounded-full px-5 py-2.5 text-[16px] font-bold" style={{ background: THEME.amber, color: '#fff' }}>
              <Pause size={17} className="fill-current" /> Pause
            </div>
            <div className="flex items-center gap-2 rounded-full border px-5 py-2.5 text-[16px] font-semibold" style={{ borderColor: THEME.line, color: THEME.muted }}>
              <SkipForward size={17} /> Skip
            </div>
            <div className="flex items-center gap-2 rounded-full border px-4 py-2.5 text-[15px] font-semibold" style={{ borderColor: THEME.line, color: THEME.muted }}>
              <Plus size={15} /> 5 min
            </div>
          </div>

          <div className="mt-4 flex items-center gap-2.5">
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
            <div className="flex items-center justify-between">
              <div className="text-[14px] font-semibold uppercase tracking-wide" style={{ color: THEME.muted }}>Today</div>
              <Sparkline data={SPARKLINE_DATA} />
            </div>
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
                  <span
                    className="flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-[5px]"
                    style={{ border: `1.5px solid ${THEME.line}` }}
                  />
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
