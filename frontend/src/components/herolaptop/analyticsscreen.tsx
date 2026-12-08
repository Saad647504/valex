'use client';

import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';

const BARS = [0.4, 0.65, 0.5, 0.8, 0.6, 0.9, 0.75];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const LINE_POINTS = [20, 35, 30, 55, 48, 70, 65, 82];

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

export default function AnalyticsScreen({ active }: { active: boolean }) {
  const completion = useCountUp(active, 72);

  const linePath = LINE_POINTS.map((v, i) => `${i === 0 ? 'M' : 'L'} ${i * 60} ${100 - v}`).join(' ');

  return (
    <div className="h-full w-full px-12 py-10" style={{ background: '#f5f0e6', fontFamily: 'Inter, system-ui, sans-serif' }}>
      <div className="mb-8 flex items-center justify-between">
        <div className="text-2xl font-extrabold tracking-tight" style={{ color: '#1a1a1a' }}>Analytics</div>
        <span className="rounded-full border px-3 py-1 text-xs font-medium" style={{ borderColor: '#e5dfd3', color: '#6b6b6b' }}>Example data</span>
      </div>

      <div className="grid grid-cols-3 gap-6">
        <div className="col-span-1 rounded-xl border p-6" style={{ background: '#fffcf5', borderColor: '#e5dfd3' }}>
          <div className="text-sm" style={{ color: '#6b6b6b' }}>Completion rate</div>
          <div className="mt-2 text-5xl font-extrabold tracking-tight" style={{ color: '#1a1a1a' }}>{completion}%</div>
          <div className="mt-4 h-2 w-full overflow-hidden rounded-full" style={{ background: '#e5dfd3' }}>
            <motion.div
              className="h-full rounded-full"
              style={{ background: '#f6dd84' }}
              initial={{ width: '0%' }}
              animate={{ width: active ? `${completion}%` : '0%' }}
            />
          </div>
        </div>

        <div className="col-span-2 rounded-xl border p-6" style={{ background: '#fffcf5', borderColor: '#e5dfd3' }}>
          <div className="mb-4 text-sm" style={{ color: '#6b6b6b' }}>Tasks completed this week</div>
          <div className="flex h-32 items-end gap-3">
            {BARS.map((h, i) => (
              <div key={i} className="flex flex-1 flex-col items-center gap-2">
                <motion.div
                  className="w-full rounded-t-md"
                  style={{ background: '#d9c6f0', transformOrigin: 'bottom' }}
                  initial={{ scaleY: 0 }}
                  animate={{ scaleY: active ? h : 0 }}
                  transition={{ delay: i * 0.06, duration: 0.6, ease: 'easeOut' }}
                />
                <span className="text-[11px]" style={{ color: '#6b6b6b' }}>{DAYS[i]}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="mt-6 rounded-xl border p-6" style={{ background: '#fffcf5', borderColor: '#e5dfd3' }}>
        <div className="mb-4 text-sm" style={{ color: '#6b6b6b' }}>Focus time trend</div>
        <svg viewBox="0 0 420 110" className="h-24 w-full" preserveAspectRatio="none">
          <motion.path
            d={linePath}
            fill="none"
            stroke="#f0b65c"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: active ? 1 : 0 }}
            transition={{ duration: 1.4, ease: 'easeInOut' }}
          />
        </svg>
      </div>
    </div>
  );
}
