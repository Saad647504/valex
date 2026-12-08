'use client';

import { useEffect, useState } from 'react';
import { Play } from 'lucide-react';

const SESSION_SECONDS = 25 * 60;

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
  const radius = 160;
  const circumference = 2 * Math.PI * radius;

  return (
    <div className="flex h-full w-full flex-col items-center justify-center" style={{ background: '#f5f0e6', fontFamily: 'Inter, system-ui, sans-serif' }}>
      <div className="relative" style={{ width: 360, height: 360 }}>
        <svg viewBox="0 0 360 360" className="h-full w-full -rotate-90">
          <circle cx="180" cy="180" r={radius} fill="none" stroke="#e5dfd3" strokeWidth="14" />
          <circle
            cx="180"
            cy="180"
            r={radius}
            fill="none"
            stroke="#f6dd84"
            strokeWidth="14"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - progress)}
            style={{ transition: 'stroke-dashoffset 1s linear' }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3">
          <div className="flex h-14 w-14 items-center justify-center rounded-full" style={{ background: '#1a1a1a' }}>
            <Play size={22} className="fill-white text-white" style={{ marginLeft: 2 }} />
          </div>
          <div className="font-mono text-6xl font-bold tracking-tight" style={{ color: '#1a1a1a' }}>
            {formatTime(secondsLeft)}
          </div>
        </div>
      </div>
      <div className="mt-8 text-center">
        <div className="text-lg font-semibold" style={{ color: '#1a1a1a' }}>Fix mobile nav overflow</div>
        <div className="mt-1 text-sm" style={{ color: '#6b6b6b' }}>Focus session &middot; Product Launch</div>
      </div>
    </div>
  );
}
