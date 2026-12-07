'use client';

import { useState, useEffect, useRef, useLayoutEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { BarChart3, Brain, Activity, Network, Atom, Layers, Users, Github } from 'lucide-react';

interface LaptopScreenProps {
  onNavigate: (view: string) => void;
  onTryDemo: () => void;
  demoLoading: boolean;
}

// The cycling panels below the mini homepage carry their own fixed-px
// text/padding. The screen's own aspect ratio is fixed (it's a % of a
// fixed-ratio canvas), so instead of chasing an exact-fit measurement,
// the panel block is scaled against a known reference screen width - tuned
// by eye across every required breakpoint rather than computed at runtime.
const PANEL_REFERENCE_WIDTH = 560;
const PANEL_MIN_SCALE = 0.62;

export default function LaptopScreen({ onNavigate, onTryDemo, demoLoading }: LaptopScreenProps) {
  const [currentView, setCurrentView] = useState(0);
  const screenRef = useRef<HTMLDivElement>(null);
  const [panelScale, setPanelScale] = useState(1);

  useLayoutEffect(() => {
    const el = screenRef.current;
    if (!el) return;
    const update = () => {
      const width = el.offsetWidth;
      setPanelScale(Math.max(PANEL_MIN_SCALE, Math.min(1, width / PANEL_REFERENCE_WIDTH)));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const interval = setInterval(() => {
      setCurrentView(prev => (prev + 1) % 4);
    }, 5000);
    return () => clearInterval(interval);
  }, []);

  const features = [
    {
      title: 'Task Analytics',
      icon: BarChart3,
      subtitle: 'Live Metrics',
      content: (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-1 text-[7px]">
            <motion.div
              className="bg-slate-800/40 p-1 rounded border border-amber-500/30"
              whileHover={{ scale: 1.02, borderColor: 'rgba(232, 168, 85, 0.6)' }}
              transition={{ duration: 0.2 }}
            >
              <div className="text-slate-400">Completion Rate</div>
              <motion.div
                className="text-amber-300 font-mono text-[8px]"
                animate={{
                  textShadow: [
                    '0 0 4px rgba(232, 168, 85, 0.8)',
                    '0 0 8px rgba(232, 168, 85, 1)',
                    '0 0 4px rgba(232, 168, 85, 0.8)'
                  ]
                }}
                transition={{ duration: 2, repeat: Infinity }}
              >
                97.3%
              </motion.div>
            </motion.div>
            <motion.div
              className="bg-slate-800/40 p-1 rounded border border-amber-500/30"
              whileHover={{ scale: 1.02, borderColor: 'rgba(232, 168, 85, 0.6)' }}
              transition={{ duration: 0.2 }}
            >
              <div className="text-slate-400">Tasks Synced</div>
              <motion.div
                className="text-amber-300 font-mono text-[8px]"
                animate={{ opacity: [0.8, 1, 0.8] }}
                transition={{ duration: 1.5, repeat: Infinity }}
              >
                128/min
              </motion.div>
            </motion.div>
          </div>
          <div className="h-4 flex gap-px mt-2 items-end bg-slate-900/30 rounded p-0.5">
            {[0.3, 0.7, 0.5, 0.9, 0.6, 0.95, 0.4, 0.8, 0.7, 0.85].map((height, i) => (
              <motion.div
                key={i}
                className="flex-1 rounded-[1px]"
                style={{
                  background: 'linear-gradient(to top, rgba(232, 168, 85, 0.8), rgba(245, 197, 130, 0.6))',
                  transformOrigin: 'bottom'
                }}
                initial={{ scaleY: 0 }}
                animate={{
                  scaleY: height,
                  opacity: [0.8, 1, 0.8]
                }}
                transition={{
                  scaleY: { delay: i * 0.05, duration: 0.6 },
                  opacity: { duration: 2, repeat: Infinity, delay: i * 0.1 }
                }}
              />
            ))}
          </div>
          <motion.div
            className="text-[6px] text-amber-400 font-mono text-center"
            animate={{ opacity: [0.5, 1, 0.5] }}
            transition={{ duration: 3, repeat: Infinity }}
          >
            Real-time sync active
          </motion.div>
        </div>
      )
    },
    {
      title: 'AI Assistant',
      icon: Brain,
      subtitle: 'Task Planning',
      content: (
        <div className="space-y-2">
          <div className="flex items-center gap-1 mb-1">
            <motion.div
              animate={{
                rotate: [0, 360],
                scale: [1, 1.1, 1]
              }}
              transition={{
                rotate: { duration: 4, repeat: Infinity, ease: "linear" },
                scale: { duration: 2, repeat: Infinity }
              }}
              className="relative"
            >
              <Atom className="w-2 h-2 text-amber-400" />
              <motion.div
                className="absolute inset-0 w-2 h-2 border border-amber-400/30 rounded-full"
                animate={{ scale: [1, 1.5, 1], opacity: [1, 0, 1] }}
                transition={{ duration: 2, repeat: Infinity }}
              />
            </motion.div>
            <span className="text-[7px] text-slate-300">Analyzing tasks</span>
            <motion.div
              animate={{ opacity: [0, 1, 0] }}
              transition={{ duration: 1, repeat: Infinity }}
              className="text-amber-400 text-[6px]"
            >
              ●
            </motion.div>
          </div>

          <div className="bg-slate-900/50 p-1.5 rounded border border-amber-500/20 relative overflow-hidden">
            <motion.div
              className="absolute top-0 left-0 h-full w-0.5 bg-amber-400"
              animate={{
                scaleY: [0, 1, 0],
                y: [0, '100%', 0]
              }}
              transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}
            />
            <div className="text-[6px] text-slate-300 mb-1">
              <motion.span
                animate={{ opacity: [0.5, 1, 0.5] }}
                transition={{ duration: 2, repeat: Infinity }}
              >
                Analyzing your workflow...
              </motion.span>
            </div>
            <div className="text-[6px] text-amber-300 font-mono">
              <motion.span
                initial={{ width: 0 }}
                animate={{ width: "100%" }}
                transition={{ duration: 3, repeat: Infinity }}
                className="inline-block overflow-hidden whitespace-nowrap"
              >
                Suggesting task assignments
              </motion.span>
            </div>
          </div>

          <div className="flex items-center justify-between text-[6px] mt-1">
            <span className="text-slate-400">Processing</span>
            <div className="flex items-center gap-1">
              <div className="w-8 h-0.5 bg-slate-700 rounded-full overflow-hidden relative">
                <motion.div
                  className="absolute inset-0 bg-gradient-to-r from-amber-500 via-amber-300 to-amber-300"
                  animate={{
                    x: ['-100%', '100%'],
                    opacity: [0, 1, 0]
                  }}
                  transition={{
                    duration: 2,
                    repeat: Infinity,
                    ease: "easeInOut"
                  }}
                />
                <motion.div
                  className="h-full bg-gradient-to-r from-amber-600/60 to-amber-400/40 rounded-full"
                  animate={{ width: ['0%', '92%', '0%'] }}
                  transition={{ duration: 4, repeat: Infinity, ease: "easeInOut" }}
                />
              </div>
              <motion.span
                className="text-amber-300 font-mono text-[6px]"
                animate={{
                  scale: [1, 1.1, 1],
                  textShadow: [
                    '0 0 2px rgba(232, 168, 85, 0.5)',
                    '0 0 6px rgba(232, 168, 85, 0.8)',
                    '0 0 2px rgba(232, 168, 85, 0.5)'
                  ]
                }}
                transition={{ duration: 2, repeat: Infinity }}
              >
                ACTIVE
              </motion.span>
            </div>
          </div>
        </div>
      )
    },
    {
      title: 'Task Board',
      icon: Layers,
      subtitle: 'Drag and drop tasks',
      content: (
        <div className="space-y-1">
          <div className="flex gap-1 text-[6px]">
            {[
              { title: 'QUEUE', color: 'slate-700/40', tasks: 2, glow: false },
              { title: 'ACTIVE', color: 'amber-500/30', tasks: 1, glow: true },
              { title: 'COMPLETE', color: 'slate-600/40', tasks: 4, glow: false }
            ].map((column, colIndex) => (
              <div
                key={colIndex}
                className={`flex-1 bg-slate-800/30 rounded border border-${column.color} p-1 relative overflow-hidden`}
              >
                {column.glow && (
                  <motion.div
                    className="absolute inset-0 bg-amber-400/5 rounded"
                    animate={{ opacity: [0, 0.3, 0] }}
                    transition={{ duration: 2, repeat: Infinity }}
                  />
                )}
                <div className={`text-slate-400 mb-1 font-medium ${column.glow ? 'text-amber-300' : ''}`}>
                  {column.title}
                </div>
                <div className="space-y-0.5">
                  {Array.from({ length: column.tasks }, (_, i) => (
                    <motion.div
                      key={i}
                      className={`h-1 rounded-sm ${
                        column.glow
                          ? 'bg-gradient-to-r from-amber-500 to-amber-300'
                          : 'bg-slate-500'
                      }`}
                      initial={{
                        x: colIndex === 0 ? -20 : colIndex === 2 ? 20 : 0,
                        opacity: 0,
                        scale: 0.8
                      }}
                      animate={{
                        x: 0,
                        opacity: 1,
                        scale: 1
                      }}
                      transition={{
                        delay: 0.2 + (colIndex * 0.1) + (i * 0.05),
                        duration: 0.4,
                        type: "spring",
                        stiffness: 200
                      }}
                      whileHover={{ scale: 1.05, y: -1 }}
                    />
                  ))}
                </div>

                {column.glow && (
                  <motion.div
                    className="absolute -inset-0.5 border border-amber-400/20 rounded pointer-events-none"
                    animate={{
                      borderColor: [
                        'rgba(232, 168, 85, 0.2)',
                        'rgba(232, 168, 85, 0.6)',
                        'rgba(232, 168, 85, 0.2)'
                      ]
                    }}
                    transition={{ duration: 2, repeat: Infinity }}
                  />
                )}
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between text-[6px] mt-1">
            <div className="flex items-center gap-1">
              <motion.div
                animate={{ rotate: [0, 360] }}
                transition={{ duration: 8, repeat: Infinity, ease: "linear" }}
              >
                <Network className="w-2 h-2 text-slate-400" />
              </motion.div>
              <span className="text-slate-400">Team sync</span>
            </div>
            <motion.div
              className="flex items-center gap-1"
              animate={{ scale: [1, 1.05, 1] }}
              transition={{ duration: 3, repeat: Infinity }}
            >
              <motion.div
                className="w-1 h-1 bg-amber-400 rounded-full"
                animate={{
                  boxShadow: [
                    '0 0 2px rgba(232, 168, 85, 0.8)',
                    '0 0 8px rgba(232, 168, 85, 1)',
                    '0 0 2px rgba(232, 168, 85, 0.8)'
                  ]
                }}
                transition={{ duration: 1.5, repeat: Infinity }}
              />
              <span className="text-white font-mono">LIVE</span>
            </motion.div>
          </div>
        </div>
      )
    },
    {
      title: 'Team Activity',
      icon: Users,
      subtitle: "Who's online",
      content: (
        <div className="space-y-2">
          <div className="text-[7px] text-slate-300 mb-1 font-medium flex items-center gap-1">
            <motion.div
              animate={{ scale: [1, 1.2, 1] }}
              transition={{ duration: 2, repeat: Infinity }}
              className="w-1 h-1 bg-amber-400 rounded-full"
            />
            Active now
          </div>

          <div className="space-y-0.5">
            {[
              { id: 'JD', action: 'Reviewing PR', status: 'active', color: 'amber' },
              { id: 'SM', action: 'Planning sprint', status: 'idle', color: 'slate' },
              { id: 'AL', action: 'Running tests', status: 'active', color: 'amber' }
            ].map((user, i) => (
              <motion.div
                key={i}
                className="flex items-center gap-1 text-[6px] p-1 bg-slate-800/20 rounded border border-slate-700/30 relative overflow-hidden"
                initial={{ x: -15, opacity: 0 }}
                animate={{ x: 0, opacity: 1 }}
                transition={{
                  delay: i * 0.2,
                  duration: 0.5,
                  type: "spring",
                  stiffness: 300
                }}
                whileHover={{
                  scale: 1.02,
                  backgroundColor: 'rgba(15, 23, 42, 0.4)'
                }}
              >
                {user.status === 'active' && (
                  <motion.div
                    className="absolute left-0 top-0 w-0.5 h-full bg-amber-400"
                    animate={{ opacity: [0.5, 1, 0.5] }}
                    transition={{ duration: 1.5, repeat: Infinity }}
                  />
                )}

                <motion.div
                  className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                    user.color === 'amber' ? 'bg-amber-400' : 'bg-slate-500'
                  }`}
                  animate={user.status === 'active' ? {
                    scale: [1, 1.3, 1],
                    boxShadow: [
                      '0 0 2px rgba(232, 168, 85, 0.6)',
                      '0 0 8px rgba(232, 168, 85, 1)',
                      '0 0 2px rgba(232, 168, 85, 0.6)'
                    ]
                  } : {}}
                  transition={{ duration: 2, repeat: Infinity, delay: i * 0.3 }}
                />

                <div className="flex items-center gap-1 flex-1 min-w-0">
                  <motion.span
                    className="text-white font-mono font-semibold"
                    animate={user.status === 'active' ? {
                      textShadow: [
                        '0 0 2px rgba(232, 168, 85, 0.5)',
                        '0 0 4px rgba(232, 168, 85, 0.8)',
                        '0 0 2px rgba(232, 168, 85, 0.5)'
                      ]
                    } : {}}
                    transition={{ duration: 2, repeat: Infinity }}
                  >
                    {user.id}
                  </motion.span>
                  <span className="text-slate-400 truncate text-[6px]">{user.action}</span>
                </div>

                {user.status === 'active' && (
                  <motion.div
                    className="absolute right-1 top-1 w-0.5 h-0.5 bg-amber-400 rounded-full"
                    animate={{
                      scale: [0, 1, 0],
                      opacity: [0, 1, 0]
                    }}
                    transition={{ duration: 1, repeat: Infinity, delay: i * 0.5 }}
                  />
                )}
              </motion.div>
            ))}
          </div>

          <div className="flex items-center justify-between text-[6px] mt-1">
            <span className="text-slate-400">Team status</span>
            <motion.div
              className="flex items-center gap-1"
              animate={{ opacity: [0.7, 1, 0.7] }}
              transition={{ duration: 1.8, repeat: Infinity }}
            >
              <motion.div
                className="w-1 h-1 bg-amber-400 rounded-full"
                animate={{
                  scale: [1, 1.3, 1],
                  boxShadow: [
                    '0 0 2px rgba(232, 168, 85, 0.8)',
                    '0 0 6px rgba(232, 168, 85, 1)',
                    '0 0 2px rgba(232, 168, 85, 0.8)'
                  ]
                }}
                transition={{ duration: 1.5, repeat: Infinity }}
              />
              <motion.span
                className="text-amber-300 font-mono"
                animate={{
                  textShadow: [
                    '0 0 2px rgba(232, 168, 85, 0.6)',
                    '0 0 4px rgba(232, 168, 85, 0.9)',
                    '0 0 2px rgba(232, 168, 85, 0.6)'
                  ]
                }}
                transition={{ duration: 2, repeat: Infinity }}
              >
                IN SYNC
              </motion.span>
            </motion.div>
          </div>
        </div>
      )
    }
  ];

  return (
    <div
      ref={screenRef}
      className="w-full h-full relative bg-black overflow-hidden"
      style={{
        containerType: 'inline-size',
        /* Clipped to the screen's actual visible trapezoid in the photo
           (measured from the source pixels - the screen is very slightly
           narrower at the bottom than the top), so content never floats
           past the bezel even though the box above is a plain rectangle. */
        clipPath: 'polygon(0% 0%, 100% 0%, 98% 100%, 2% 100%)',
        borderRadius: '1px',
        border: '1px solid rgba(0,0,0,0.95)',
        boxShadow: `
          inset 0 0 30px rgba(0,0,0,0.98),
          inset 0 0 60px rgba(232, 168, 85, 0.03),
          inset 0 1px 3px rgba(0,0,0,0.9),
          0 0 8px rgba(232, 168, 85, 0.08)
        `
      }}>

      {/* Professional LCD substrate */}
      <div
        className="absolute inset-0"
        style={{
          background: `
            linear-gradient(135deg, #000000 0%, #0a0a0a 30%, #1a1a1a 70%, #0a0a0a 100%),
            repeating-linear-gradient(90deg,
              rgba(255,255,255,0.003) 0px,
              rgba(100,116,139,0.002) 0.33px,
              rgba(148,163,184,0.003) 0.66px,
              transparent 1px
            )
          `,
          borderRadius: '1px'
        }}>

        {/* Advanced surface simulation */}
        <div
          className="absolute inset-0"
          style={{
            background: `
              radial-gradient(ellipse 70% 50% at 25% 20%, rgba(255,255,255,0.01) 0%, transparent 40%),
              radial-gradient(ellipse 40% 30% at 75% 80%, rgba(255,255,255,0.006) 0%, transparent 30%),
              linear-gradient(45deg, transparent 48%, rgba(100,116,139,0.008) 50%, transparent 52%)
            `,
            borderRadius: '1px'
          }}
        />

        {/* Real homepage + live preview, stacked */}
        <div className="h-full flex flex-col p-[6%]">
          {/* Mini homepage - the actual hero, with real clickable buttons */}
          <div className="flex-shrink-0 pb-[2.5%] border-b border-amber-500/10">
            <div
              className="font-bold tracking-tight text-white"
              style={{ fontSize: '10cqw', lineHeight: 1 }}
            >
              VALEX
            </div>
            <div
              className="text-slate-300 mt-[2%]"
              style={{ fontSize: '3.8cqw', lineHeight: 1.25 }}
            >
              Real-time project boards for small teams
            </div>
            <div className="flex items-center gap-[2%] mt-[3%]">
              <button
                onClick={onTryDemo}
                disabled={demoLoading}
                className="rounded-[2px] bg-amber-400 font-bold text-black disabled:opacity-60"
                style={{ fontSize: '3.4cqw', padding: '1.5cqw 3cqw' }}
              >
                {demoLoading ? '...' : 'Try demo'}
              </button>
              <button
                onClick={() => onNavigate('login')}
                className="rounded-[2px] border border-slate-500 font-semibold text-slate-200"
                style={{ fontSize: '3.4cqw', padding: '1.5cqw 3cqw' }}
              >
                Sign in
              </button>
              <a
                href="https://github.com/Saad647504/valex"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center text-slate-400"
                style={{ gap: '1.2cqw', fontSize: '3.4cqw', padding: '1.5cqw 2cqw' }}
              >
                <Github style={{ width: '3.6cqw', height: '3.6cqw' }} />
                GitHub
              </a>
            </div>
          </div>

          {/* Live preview - the original cycling panels, restyled warm. The
              panels inside were designed at their own fixed padding, so the
              whole block is measured against the real available space here
              and scaled down by exactly the ratio needed, never overflowing
              into the homepage above it or past the bezel below. */}
          <div className="flex-1 min-h-0 pt-[4%] flex flex-col justify-center overflow-hidden">
            <AnimatePresence mode="wait">
              <motion.div
                key="features"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.8 }}
                className="flex flex-col justify-center"
                style={{ zoom: panelScale } as React.CSSProperties}
              >
                <div className="relative">
                  <motion.div
                    className="bg-gradient-to-br from-black/80 to-slate-900/60 rounded border border-amber-500/20 p-2 relative overflow-hidden"
                    key={currentView}
                    initial={{ opacity: 0, y: 10, scale: 0.95 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ duration: 0.8, ease: [0.23, 1, 0.320, 1] }}
                    style={{
                      boxShadow: 'inset 0 0 20px rgba(0, 0, 0, 0.3), 0 8px 32px rgba(0, 0, 0, 0.2)'
                    }}
                  >
                    {/* Animated border glow */}
                    <motion.div
                      className="absolute -inset-0.5 rounded-lg"
                      animate={{
                        background: [
                          'linear-gradient(90deg, rgba(0, 0, 0, 0.8) 0%, rgba(232, 168, 85, 0.1) 50%, rgba(0, 0, 0, 0.8) 100%)',
                          'linear-gradient(90deg, rgba(0, 0, 0, 0.6) 0%, rgba(232, 168, 85, 0.15) 50%, rgba(0, 0, 0, 0.6) 100%)',
                          'linear-gradient(90deg, rgba(0, 0, 0, 0.8) 0%, rgba(232, 168, 85, 0.1) 50%, rgba(0, 0, 0, 0.8) 100%)'
                        ]
                      }}
                      transition={{ duration: 4, repeat: Infinity, ease: "easeInOut" }}
                    />

                    {/* Feature header */}
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-1.5">
                        {(() => {
                          const IconComponent = features[currentView]?.icon;
                          return IconComponent ? (
                            <motion.div
                              animate={{ rotate: [0, 5, -5, 0] }}
                              transition={{ duration: 2, repeat: Infinity }}
                            >
                              <IconComponent className="w-3 h-3 text-amber-400" />
                            </motion.div>
                          ) : null;
                        })()}
                        <div>
                          <motion.div
                            className="text-[8px] font-semibold text-white tracking-wide"
                            animate={{
                              textShadow: [
                                '0 0 2px rgba(255, 255, 255, 0.5)',
                                '0 0 4px rgba(255, 255, 255, 0.8)',
                                '0 0 2px rgba(255, 255, 255, 0.5)'
                              ]
                            }}
                            transition={{ duration: 3, repeat: Infinity }}
                          >
                            {features[currentView]?.title}
                          </motion.div>
                          <div className="text-[6px] text-amber-400 font-medium">
                            {features[currentView]?.subtitle}
                          </div>
                        </div>
                      </div>
                      <motion.div
                        className="flex items-center gap-0.5"
                        animate={{ opacity: [0.5, 1, 0.5] }}
                        transition={{ duration: 1.5, repeat: Infinity }}
                      >
                        <motion.div
                          animate={{ rotate: [0, 360] }}
                          transition={{ duration: 2, repeat: Infinity, ease: "linear" }}
                        >
                          <Activity className="w-2 h-2 text-amber-400" />
                        </motion.div>
                        <motion.div
                          className="w-1 h-1 bg-amber-400 rounded-full"
                          animate={{ scale: [1, 1.5, 1] }}
                          transition={{ duration: 1, repeat: Infinity }}
                        />
                      </motion.div>
                    </div>

                    {/* Feature content */}
                    <div className="min-h-[60px]">
                      {features[currentView]?.content}
                    </div>
                  </motion.div>

                  {/* Progress indicators */}
                  <div className="flex justify-center gap-1 mt-2">
                    {features.map((_, i) => (
                      <motion.div
                        key={i}
                        className="w-4 h-0.5 rounded-full bg-slate-700 overflow-hidden relative"
                        animate={{
                          backgroundColor: i === currentView ? '#475569' : '#374151',
                          boxShadow: i === currentView ?
                            '0 0 4px rgba(232, 168, 85, 0.6)' : 'none'
                        }}
                        transition={{ duration: 0.4 }}
                      >
                        {i === currentView && (
                          <motion.div
                            className="h-full bg-gradient-to-r from-amber-500 via-amber-300 to-amber-500 rounded-full relative"
                            initial={{ width: 0 }}
                            animate={{ width: '100%' }}
                            transition={{ duration: 5, ease: "linear" }}
                          >
                            <motion.div
                              className="absolute inset-0 bg-white/30 rounded-full"
                              animate={{ x: ['-100%', '100%'] }}
                              transition={{ duration: 1.5, repeat: Infinity, ease: "easeInOut" }}
                            />
                          </motion.div>
                        )}
                      </motion.div>
                    ))}
                  </div>
                </div>

                {/* System status */}
                <div className="flex justify-center gap-4 text-[6px] mt-2">
                  <motion.div
                    className="flex items-center gap-1"
                    animate={{ opacity: [0.7, 1, 0.7] }}
                    transition={{ duration: 2, repeat: Infinity }}
                  >
                    <motion.div
                      className="w-1 h-1 bg-amber-400 rounded-full relative"
                      animate={{
                        scale: [1, 1.3, 1],
                        boxShadow: [
                          '0 0 2px rgba(232, 168, 85, 0.8)',
                          '0 0 6px rgba(232, 168, 85, 1)',
                          '0 0 2px rgba(232, 168, 85, 0.8)'
                        ]
                      }}
                      transition={{ duration: 1.5, repeat: Infinity }}
                    >
                      <motion.div
                        className="absolute inset-0 w-1 h-1 border border-amber-400/40 rounded-full"
                        animate={{ scale: [1, 2, 1], opacity: [1, 0, 1] }}
                        transition={{ duration: 2, repeat: Infinity }}
                      />
                    </motion.div>
                    <motion.span
                      className="text-slate-300 font-medium tracking-wide"
                      animate={{
                        textShadow: [
                          '0 0 2px rgba(148, 163, 184, 0.5)',
                          '0 0 4px rgba(148, 163, 184, 0.8)',
                          '0 0 2px rgba(148, 163, 184, 0.5)'
                        ]
                      }}
                      transition={{ duration: 3, repeat: Infinity }}
                    >
                      LIVE
                    </motion.span>
                  </motion.div>
                </div>
              </motion.div>
            </AnimatePresence>
          </div>
        </div>

        {/* Professional edge treatment */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background: `
              radial-gradient(ellipse 88% 80% at center, transparent 0%, rgba(0,0,0,0.08) 100%),
              linear-gradient(to bottom, rgba(0,0,0,0.03) 0%, transparent 10%, transparent 90%, rgba(0,0,0,0.03) 100%)
            `,
            borderRadius: '1px'
          }}
        />

        {/* Slightly lower contrast, like a real display under ambient light */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{ background: 'rgba(40, 38, 35, 0.06)' }}
        />

        {/* Subtle screen reflection / glare */}
        <motion.div
          className="absolute inset-0 pointer-events-none"
          style={{
            background: `linear-gradient(125deg, transparent 0%, rgba(255,255,255,0.05) 20%, transparent 32%, transparent 68%, rgba(255,255,255,0.025) 80%, transparent 100%)`,
            borderRadius: '1px'
          }}
          animate={{ opacity: [0.5, 0.8, 0.5] }}
          transition={{ duration: 8, repeat: Infinity }}
        />
      </div>
    </div>
  );
}
