'use client';

import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';

const LINES = [
  'Breaking down "Fix mobile nav overflow"...',
  '1. Reproduce on a 375px viewport (15m)',
  '2. Identify the overflowing flex item (20m)',
  '3. Patch the breakpoint, re-test (30m)',
  'Estimated: 1h 5m total',
];

export default function AiScreen({ active }: { active: boolean }) {
  const [lineIndex, setLineIndex] = useState(0);
  const [charIndex, setCharIndex] = useState(0);

  useEffect(() => {
    if (!active) { setLineIndex(0); setCharIndex(0); return; }
    const current = LINES[lineIndex];
    if (!current) return;
    if (charIndex < current.length) {
      const t = setTimeout(() => setCharIndex(c => c + 1), 18);
      return () => clearTimeout(t);
    }
    if (lineIndex < LINES.length - 1) {
      const t = setTimeout(() => { setLineIndex(i => i + 1); setCharIndex(0); }, 350);
      return () => clearTimeout(t);
    }
  }, [active, lineIndex, charIndex]);

  return (
    <div className="flex h-full w-full flex-col px-16 py-14" style={{ background: '#f5f0e6', fontFamily: 'Inter, system-ui, sans-serif' }}>
      <div className="mb-8 flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg" style={{ background: '#f6dd84' }}>
          <Sparkles size={18} color="#1a1a1a" />
        </div>
        <div className="text-2xl font-extrabold tracking-tight" style={{ color: '#1a1a1a' }}>AI suggestions</div>
      </div>

      <div className="flex-1 rounded-xl border p-8" style={{ background: '#fffcf5', borderColor: '#e5dfd3' }}>
        <div className="space-y-3 font-mono text-lg leading-relaxed" style={{ color: '#1a1a1a' }}>
          {LINES.slice(0, lineIndex).map((line, i) => (
            <div key={i} style={{ color: i === 0 ? '#6b6b6b' : '#1a1a1a' }}>{line}</div>
          ))}
          <div style={{ color: lineIndex === 0 ? '#6b6b6b' : '#1a1a1a' }}>
            {LINES[lineIndex]?.slice(0, charIndex)}
            <span
              className="inline-block"
              style={{
                width: 10,
                height: 22,
                marginLeft: 2,
                background: '#f6dd84',
                verticalAlign: 'text-bottom',
                animation: 'ai-cursor-blink 1s step-end infinite',
              }}
            />
          </div>
        </div>
      </div>
      <style>{`
        @keyframes ai-cursor-blink { 50% { opacity: 0; } }
      `}</style>
    </div>
  );
}
