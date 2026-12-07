'use client';

import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import MiniKanbanPreview from '@/components/shared/minikanbanpreview';

interface Particle {
  id: number;
  x: number;
  y: number;
  delay: number;
  duration: number;
}

export default function LaptopScreen() {
  const [showWelcome, setShowWelcome] = useState(true);
  const [particles, setParticles] = useState<Particle[]>([]);

  useEffect(() => {
    // Create floating particles for welcome screen
    const createParticles = () => {
      const newParticles = Array.from({ length: 15 }, (_, i) => ({
        id: i,
        x: Math.random() * 100,
        y: Math.random() * 100,
        delay: Math.random() * 3,
        duration: 8 + Math.random() * 4
      }));
      setParticles(newParticles);
    };

    createParticles();

    // Show welcome for 4 seconds, then settle into the live board preview
    const welcomeTimer = setTimeout(() => {
      setShowWelcome(false);
    }, 4000);

    return () => clearTimeout(welcomeTimer);
  }, []);

  return (
    <div
      className="w-full h-full relative bg-black overflow-hidden"
      style={{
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

        {/* Premium interface container */}
        <div className="h-full flex flex-col justify-center p-2">

          <AnimatePresence mode="wait">
            {showWelcome ? (
              <motion.div
                key="welcome"
                initial={{ opacity: 0, scale: 0.8, rotateY: -10 }}
                animate={{ opacity: 1, scale: 1, rotateY: 0 }}
                exit={{ opacity: 0, scale: 1.1, rotateY: 10 }}
                transition={{
                  duration: 1,
                  ease: [0.23, 1, 0.320, 1],
                  staggerChildren: 0.2
                }}
                className="text-center h-full flex flex-col justify-center relative"
              >
                {/* Floating particles background */}
                {particles.map(particle => (
                  <motion.div
                    key={particle.id}
                    className="absolute w-0.5 h-0.5 bg-amber-400/60 rounded-full"
                    style={{
                      left: `${particle.x}%`,
                      top: `${particle.y}%`,
                    }}
                    animate={{
                      y: [0, -20, 0],
                      opacity: [0, 1, 0],
                      scale: [0, 1, 0]
                    }}
                    transition={{
                      duration: particle.duration,
                      repeat: Infinity,
                      delay: particle.delay,
                      ease: "easeInOut"
                    }}
                  />
                ))}

                {/* Matrix-style scanning lines */}
                <motion.div
                  className="absolute inset-0 opacity-20"
                  style={{
                    background: `repeating-linear-gradient(
                      90deg,
                      transparent,
                      transparent 2px,
                      rgba(232, 168, 85, 0.1) 2px,
                      rgba(232, 168, 85, 0.1) 4px
                    )`
                  }}
                  animate={{ x: ['-100%', '100%'] }}
                  transition={{ duration: 3, repeat: Infinity, ease: "linear" }}
                />

                {/* Holographic VALEX logo */}
                <motion.div
                  className="mb-2 relative"
                  initial={{ y: -30, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ delay: 0.3, duration: 1, ease: "easeOut" }}
                >
                  <motion.div
                    className="text-xl font-bold tracking-[0.3em] mb-1 relative z-10"
                    style={{
                      background: 'linear-gradient(135deg, #ffffff 0%, #e8a855 30%, #c9822f 60%, #ffffff 100%)',
                      WebkitBackgroundClip: 'text',
                      WebkitTextFillColor: 'transparent',
                    }}
                    animate={{
                      filter: [
                        'drop-shadow(0 0 10px rgba(232, 168, 85, 0.6)) blur(0px)',
                        'drop-shadow(0 0 20px rgba(232, 168, 85, 1)) blur(0px)',
                        'drop-shadow(0 0 10px rgba(232, 168, 85, 0.6)) blur(0px)'
                      ],
                      textShadow: [
                        '0 0 10px rgba(232, 168, 85, 0.8)',
                        '0 0 20px rgba(232, 168, 85, 1)',
                        '0 0 10px rgba(232, 168, 85, 0.8)'
                      ]
                    }}
                    transition={{ duration: 3, repeat: Infinity }}
                  >
                    VALEX
                  </motion.div>

                  {/* Holographic outline effect */}
                  <motion.div
                    className="absolute inset-0 text-xl font-bold tracking-[0.3em] text-amber-400/30 -z-10"
                    animate={{
                      scale: [1, 1.02, 1],
                      opacity: [0.3, 0.6, 0.3]
                    }}
                    transition={{ duration: 2, repeat: Infinity }}
                  >
                    VALEX
                  </motion.div>
                </motion.div>

                {/* Subtitle */}
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.8, duration: 0.8 }}
                  className="space-y-2 relative"
                >
                  <motion.div
                    className="text-[8px] text-amber-400 font-mono tracking-[0.3em] uppercase relative"
                    animate={{
                      textShadow: [
                        '0 0 5px rgba(232, 168, 85, 0.6)',
                        '0 0 10px rgba(232, 168, 85, 0.8)',
                        '0 0 5px rgba(232, 168, 85, 0.6)'
                      ]
                    }}
                    transition={{ duration: 4, repeat: Infinity }}
                  >
                    TASK ORCHESTRATION
                  </motion.div>

                  <motion.div
                    className="text-[7px] text-slate-300 leading-relaxed max-w-[85%] mx-auto"
                    initial={{ y: 15, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    transition={{ delay: 1.4, duration: 0.6 }}
                  >
                    Real-time task management for small teams
                  </motion.div>

                  {/* Loading sequence */}
                  <motion.div
                    className="flex justify-center mt-3 gap-1"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ delay: 2.2, duration: 0.4 }}
                  >
                    {[0, 1, 2, 3, 4].map(i => (
                      <motion.div
                        key={i}
                        className="w-1 h-0.5 bg-amber-400 rounded-full"
                        animate={{
                          scaleY: [1, 3, 1],
                          opacity: [0.3, 1, 0.3],
                          boxShadow: [
                            '0 0 2px rgba(232, 168, 85, 0.5)',
                            '0 0 8px rgba(232, 168, 85, 1)',
                            '0 0 2px rgba(232, 168, 85, 0.5)'
                          ]
                        }}
                        transition={{
                          duration: 1,
                          repeat: Infinity,
                          delay: i * 0.1,
                          ease: "easeInOut"
                        }}
                      />
                    ))}
                  </motion.div>

                  {/* System initialization text */}
                  <motion.div
                    className="text-[6px] text-slate-400 font-mono mt-2"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ delay: 2.8, duration: 0.6 }}
                    >
                      <motion.span
                        animate={{ opacity: [0, 1, 0] }}
                        transition={{ duration: 2, repeat: Infinity, delay: 0.5 }}
                      >
                        Loading workspace...
                      </motion.span>
                    </motion.div>
                  </motion.div>

                  {/* Holographic grid overlay */}
                  <motion.div
                    className="absolute inset-0 opacity-10"
                    style={{
                      backgroundImage: `
                        linear-gradient(rgba(232, 168, 85, 0.3) 1px, transparent 1px),
                        linear-gradient(90deg, rgba(232, 168, 85, 0.3) 1px, transparent 1px)
                      `,
                      backgroundSize: '20px 20px'
                    }}
                    animate={{
                      backgroundPosition: ['0px 0px', '20px 20px'],
                      opacity: [0.05, 0.15, 0.05]
                    }}
                    transition={{ duration: 8, repeat: Infinity, ease: "linear" }}
                  />
              </motion.div>
            ) : (
              <motion.div
                key="board"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.8 }}
                className="h-full flex flex-col justify-center"
              >
                <div className="relative">
                  <motion.div
                    className="bg-gradient-to-br from-black/80 to-slate-900/60 rounded border border-amber-500/20 backdrop-blur-sm relative overflow-hidden"
                    initial={{ opacity: 0, y: 10, scale: 0.95 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ duration: 0.8, ease: [0.23, 1, 0.320, 1] }}
                    style={{
                      height: '90px',
                      boxShadow: 'inset 0 0 20px rgba(0, 0, 0, 0.3), 0 8px 32px rgba(0, 0, 0, 0.2)'
                    }}
                  >
                    <MiniKanbanPreview />
                  </motion.div>
                </div>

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
            )}
          </AnimatePresence>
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

          {/* Subtle screen reflection */}
          <motion.div
            className="absolute inset-0 pointer-events-none"
            style={{
              background: `linear-gradient(125deg, transparent 0%, rgba(255,255,255,0.004) 20%, transparent 25%, transparent 75%, rgba(255,255,255,0.002) 80%, transparent 100%)`,
              borderRadius: '1px'
            }}
            animate={{ opacity: [0.5, 0.8, 0.5] }}
            transition={{ duration: 8, repeat: Infinity }}
          />
        </div>
      </div>
  );
}
