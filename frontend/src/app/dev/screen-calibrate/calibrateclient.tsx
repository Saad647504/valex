'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import Image from 'next/image';
import desk1 from '@/images/deskfinal.png';
import { computeMatrix3d, type Point } from '@/lib/quadmatrix';
import { SCREEN_CORNERS, quadClipPath } from '@/lib/laptopscreencorners';

// Mirrors deskscene.tsx's laptop overlay box position and
// laptopscreen.tsx's stage resolution - kept as plain local constants
// since those are just layout numbers, not a second copy of the corners
// themselves (those come from the shared SCREEN_CORNERS import, same as
// production, so this page can't drift out of sync with what ships).
const NAV_H = 65;
const STAGE_W = 960;
const STAGE_H = 600;

type CornerKey = 'topLeft' | 'topRight' | 'bottomRight' | 'bottomLeft';
const CORNER_LABELS: Record<CornerKey, string> = {
  topLeft: 'TL',
  topRight: 'TR',
  bottomRight: 'BR',
  bottomLeft: 'BL',
};
const CORNER_COLORS: Record<CornerKey, string> = {
  topLeft: '#4ade80',
  topRight: '#60a5fa',
  bottomRight: '#f87171',
  bottomLeft: '#fbbf24',
};

function ReferenceGrid() {
  const lines = Array.from({ length: 9 }, (_, i) => i / 8);
  return (
    <div className="relative h-full w-full" style={{ background: '#111' }}>
      {lines.map(f => (
        <div key={`v${f}`} className="absolute top-0 h-full" style={{ left: `${f * 100}%`, width: 1, background: 'rgba(255,255,255,0.25)' }} />
      ))}
      {lines.map(f => (
        <div key={`h${f}`} className="absolute left-0 w-full" style={{ top: `${f * 100}%`, height: 1, background: 'rgba(255,255,255,0.25)' }} />
      ))}
      <div className="absolute inset-0" style={{ border: '3px solid #f6dd84' }} />
      <div className="absolute left-0 top-0 flex h-full w-full items-center justify-center text-6xl font-bold text-white/20">
        960x600
      </div>
    </div>
  );
}

export default function CalibrateClient() {
  const [corners, setCorners] = useState<Record<CornerKey, Point>>(SCREEN_CORNERS);
  const [selected, setSelected] = useState<CornerKey>('topLeft');
  const [copied, setCopied] = useState(false);
  const [boxSize, setBoxSize] = useState({ w: 1, h: 1 });
  const boxRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef<CornerKey | null>(null);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const update = () => setBoxSize({ w: el.offsetWidth, h: el.offsetHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const clampSet = useCallback((key: CornerKey, fx: number, fy: number) => {
    setCorners(prev => ({ ...prev, [key]: { x: Math.round(fx * 10000) / 10000, y: Math.round(fy * 10000) / 10000 } }));
  }, []);

  // Window-level listeners while dragging, instead of relying on pointer
  // capture + bubbling to a root handler - more robust across browsers/
  // automated input, since the move/up listeners are explicitly attached
  // and removed rather than depending on capture redirecting bubbled events.
  const handlePointerDown = (key: CornerKey) => (e: React.PointerEvent) => {
    e.preventDefault();
    setSelected(key);
    draggingRef.current = key;

    const onMove = (ev: PointerEvent) => {
      const dragKey = draggingRef.current;
      if (!dragKey || !boxRef.current) return;
      const rect = boxRef.current.getBoundingClientRect();
      clampSet(dragKey, (ev.clientX - rect.left) / rect.width, (ev.clientY - rect.top) / rect.height);
    };
    const onUp = () => {
      draggingRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
      e.preventDefault();
      const stepPx = e.shiftKey ? 0.1 : 1;
      const dxFrac = stepPx / boxSize.w;
      const dyFrac = stepPx / boxSize.h;
      let dx = 0, dy = 0;
      if (e.key === 'ArrowLeft') dx = -dxFrac;
      if (e.key === 'ArrowRight') dx = dxFrac;
      if (e.key === 'ArrowUp') dy = -dyFrac;
      if (e.key === 'ArrowDown') dy = dyFrac;
      setCorners(prev => {
        const c = prev[selected];
        return { ...prev, [selected]: { x: Math.round((c.x + dx) * 10000) / 10000, y: Math.round((c.y + dy) * 10000) / 10000 } };
      });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selected, boxSize]);

  const matrix = computeMatrix3d(
    [{ x: 0, y: 0 }, { x: STAGE_W, y: 0 }, { x: STAGE_W, y: STAGE_H }, { x: 0, y: STAGE_H }],
    [
      { x: corners.topLeft.x * boxSize.w, y: corners.topLeft.y * boxSize.h },
      { x: corners.topRight.x * boxSize.w, y: corners.topRight.y * boxSize.h },
      { x: corners.bottomRight.x * boxSize.w, y: corners.bottomRight.y * boxSize.h },
      { x: corners.bottomLeft.x * boxSize.w, y: corners.bottomLeft.y * boxSize.h },
    ]
  );

  const isDirty = JSON.stringify(corners) !== JSON.stringify(SCREEN_CORNERS);

  const copyValues = async () => {
    const text = `export const SCREEN_CORNERS = {
  topLeft: { x: ${corners.topLeft.x}, y: ${corners.topLeft.y} },
  topRight: { x: ${corners.topRight.x}, y: ${corners.topRight.y} },
  bottomRight: { x: ${corners.bottomRight.x}, y: ${corners.bottomRight.y} },
  bottomLeft: { x: ${corners.bottomLeft.x}, y: ${corners.bottomLeft.y} },
};`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard API blocked - the <pre> below still shows the values to copy by hand
    }
  };

  return (
    <div className="relative min-h-screen w-full bg-black text-white">
      {/* Instructions / output panel */}
      <div className="fixed left-4 top-4 z-50 w-80 rounded-lg border border-white/20 bg-black/90 p-4 text-xs leading-relaxed">
        <div className="mb-2 text-sm font-bold">Screen calibration</div>
        <ul className="mb-3 space-y-1 text-white/70">
          <li>Drag a corner handle to move it.</li>
          <li>Click a handle to select it, then use arrow keys (1px, Shift = 0.1px).</li>
          <li>Selected: <span className="font-bold" style={{ color: CORNER_COLORS[selected] }}>{CORNER_LABELS[selected]}</span></li>
          {isDirty && <li className="text-amber-400">Unsaved - paste into src/lib/laptopscreencorners.ts</li>}
        </ul>
        <pre className="mb-2 overflow-x-auto rounded bg-white/5 p-2 text-[10px]">
{`topLeft:     ${corners.topLeft.x.toFixed(4)}, ${corners.topLeft.y.toFixed(4)}
topRight:    ${corners.topRight.x.toFixed(4)}, ${corners.topRight.y.toFixed(4)}
bottomRight: ${corners.bottomRight.x.toFixed(4)}, ${corners.bottomRight.y.toFixed(4)}
bottomLeft:  ${corners.bottomLeft.x.toFixed(4)}, ${corners.bottomLeft.y.toFixed(4)}`}
        </pre>
        <button
          onClick={copyValues}
          className="w-full rounded bg-amber-400 px-3 py-2 text-xs font-bold text-black hover:opacity-90"
        >
          {copied ? 'Copied!' : 'Copy values'}
        </button>
      </div>

      {/* Scene replica - same math as deskscene.tsx's stage sizing */}
      <div className="flex justify-center bg-black" style={{ height: `calc(100vh - ${NAV_H}px)`, marginTop: NAV_H }}>
        <div className="relative" style={{ width: `min(100vw, calc((100vh - ${NAV_H}px) * 1.5))`, aspectRatio: '3 / 2' }}>
          <Image
            src={desk1}
            alt=""
            fill
            className="object-cover"
            style={{ filter: 'sepia(0.65) saturate(0.65) hue-rotate(-25deg) brightness(0.95)' }}
            priority
          />

          {/* Laptop bounding box - matches deskscene.tsx exactly */}
          <div className="absolute" style={{ top: '17.6%', left: '33%', width: '31.8%', height: '27.2%' }}>
            <div ref={boxRef} className="relative h-full w-full">
              {/* Same single clip-path + background + overlays as
                  laptopscreen.tsx in production - no separate reference
                  shape, so what's seen here while dragging is exactly what
                  ships once these corners are pasted in. */}
              <div
                className="absolute inset-0"
                style={{
                  clipPath: quadClipPath(corners),
                  background: 'linear-gradient(155deg, #0c0c0c 0%, #000 65%)',
                  boxShadow: 'inset 0 0 14px rgba(0,0,0,0.65)',
                }}
              >
                <div className="absolute inset-0 overflow-hidden">
                  <div className="absolute left-0 top-0" style={{ width: STAGE_W, height: STAGE_H, transform: matrix, transformOrigin: '0 0' }}>
                    <ReferenceGrid />
                  </div>

                  {/* Realism overlays, identical to production */}
                  <div
                    className="pointer-events-none absolute inset-0"
                    style={{ background: 'radial-gradient(ellipse 85% 80% at center, transparent 60%, rgba(0,0,0,0.16) 100%)' }}
                  />
                  <div
                    className="pointer-events-none absolute inset-0"
                    style={{ background: 'linear-gradient(125deg, rgba(255,255,255,0.05) 0%, transparent 32%)' }}
                  />
                  <div
                    className="pointer-events-none absolute inset-0"
                    style={{
                      opacity: 0.05,
                      mixBlendMode: 'overlay',
                      backgroundImage:
                        "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='120' height='120'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/></filter><rect width='100%25' height='100%25' filter='url(%23n)'/></svg>\")",
                      backgroundSize: '160px 160px',
                    }}
                  />
                </div>
              </div>

              {/* Draggable corner handles - unclipped siblings so they're
                  always visible regardless of where the quad currently
                  sits. Visible marker is a tiny dot exactly on the point
                  (so it doesn't hide the corner underneath it); the actual
                  draggable hit area is a larger invisible ring around that
                  dot. */}
              {(Object.keys(corners) as CornerKey[]).map(key => (
                <div
                  key={key}
                  onPointerDown={handlePointerDown(key)}
                  className="absolute flex cursor-grab items-center justify-center rounded-full active:cursor-grabbing"
                  style={{
                    left: `${corners[key].x * 100}%`,
                    top: `${corners[key].y * 100}%`,
                    width: 36,
                    height: 36,
                    marginLeft: -18,
                    marginTop: -18,
                    background: selected === key ? 'rgba(255,255,255,0.12)' : 'transparent',
                    zIndex: 10,
                  }}
                >
                  <div
                    className="pointer-events-none rounded-full"
                    style={{
                      width: 8,
                      height: 8,
                      background: CORNER_COLORS[key],
                      border: '1px solid white',
                      boxShadow: selected === key ? '0 0 0 3px rgba(255,255,255,0.7)' : '0 1px 3px rgba(0,0,0,0.8)',
                    }}
                  />
                  <span
                    className="pointer-events-none absolute whitespace-nowrap rounded bg-black/80 px-1 font-bold"
                    style={{
                      fontSize: 9,
                      color: CORNER_COLORS[key],
                      left: key === 'topLeft' || key === 'bottomLeft' ? -4 : 22,
                      top: key === 'topLeft' || key === 'topRight' ? -16 : 22,
                    }}
                  >
                    {CORNER_LABELS[key]}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
