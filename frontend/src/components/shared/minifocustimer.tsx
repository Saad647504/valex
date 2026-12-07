'use client';

import { useEffect, useState } from 'react';
import { Play } from 'lucide-react';

const SESSION_SECONDS = 25 * 60;

function formatTime(totalSeconds: number) {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

/* A small, continuously-looping countdown preview for the tablet - the
   same focus-timer concept the real Focus Timer page implements, shown
   here as ambient motion rather than fake copy. */
export default function MiniFocusTimer() {
  const [secondsLeft, setSecondsLeft] = useState(SESSION_SECONDS);

  useEffect(() => {
    const interval = setInterval(() => {
      setSecondsLeft(prev => (prev <= 1 ? SESSION_SECONDS : prev - 1));
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  const progress = 1 - secondsLeft / SESSION_SECONDS;
  const radius = 42;
  const circumference = 2 * Math.PI * radius;

  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-[6%] bg-slate-950">
      <div className="relative" style={{ width: '48%', aspectRatio: '1 / 1' }}>
        <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
          <circle cx="50" cy="50" r={radius} fill="none" stroke="rgba(232,168,85,0.15)" strokeWidth="6" />
          <circle
            cx="50"
            cy="50"
            r={radius}
            fill="none"
            stroke="#e8a855"
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - progress)}
            style={{ transition: 'stroke-dashoffset 1s linear' }}
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center">
          <Play className="h-[22%] w-[22%] fill-amber-400 text-amber-400" />
        </div>
      </div>
      <div className="font-mono text-[9px] font-bold tracking-wide text-amber-200">{formatTime(secondsLeft)}</div>
      <div className="text-[6px] uppercase tracking-widest text-slate-500">Focus session</div>
    </div>
  );
}
