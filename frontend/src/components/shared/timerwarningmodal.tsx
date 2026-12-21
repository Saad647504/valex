'use client';

import { motion, AnimatePresence } from 'framer-motion';
import { X, Clock, AlertTriangle, Play, StopCircle } from 'lucide-react';
import { useEffect } from 'react';

interface TimerWarningModalProps {
  isOpen: boolean;
  currentTaskTitle: string;
  newTaskTitle: string;
  onContinue: () => void;
  onSwitch: () => void;
  timeLeft: string;
}

export default function TimerWarningModal({
  isOpen,
  currentTaskTitle,
  newTaskTitle,
  onContinue,
  onSwitch,
  timeLeft
}: TimerWarningModalProps) {
  // Handle Escape key
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onContinue();
      }
    };

    if (isOpen) {
      document.addEventListener('keydown', handleKeyDown);
      return () => document.removeEventListener('keydown', handleKeyDown);
    }
  }, [isOpen, onContinue]);

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 bg-ink/30 flex items-start justify-center pt-20 z-[9999]"
        onClick={onContinue} // Click outside to continue current task
      >
        <motion.div
          initial={{ scale: 0.8, opacity: 0, y: -50 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          exit={{ scale: 0.8, opacity: 0, y: -50 }}
          className="w-full max-w-lg mx-4 mt-8"
          onClick={(e) => e.stopPropagation()} // Prevent closing when clicking modal content
        >
          <div className="bg-surface p-8 rounded-card border border-line shadow-card">
            {/* Header */}
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-red-500/15 rounded-full flex items-center justify-center">
                  <AlertTriangle className="w-5 h-5 text-red-600" />
                </div>
                <div>
                  <h2 className="text-lg font-heading font-bold text-ink">Focus Timer Active</h2>
                  <p className="text-red-600 text-sm font-medium">{timeLeft} remaining</p>
                </div>
              </div>
              <button
                onClick={onContinue}
                className="w-8 h-8 rounded-full border border-line hover:bg-bg flex items-center justify-center text-muted hover:text-ink transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Content */}
            <div className="space-y-4 mb-6">
              {/* Current Task */}
              <div className="bg-bg border border-line rounded-btn p-4">
                <div className="flex items-center gap-3 mb-2">
                  <Clock className="w-4 h-4 text-cta" />
                  <span className="text-xs font-medium text-muted uppercase tracking-wide">Currently Working On</span>
                </div>
                <p className="text-ink font-medium">{currentTaskTitle}</p>
                <div className="flex items-center gap-2 mt-2">
                  <div className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse"></div>
                  <span className="text-xs text-emerald-600 font-medium">Focus session in progress</span>
                </div>
              </div>

              {/* Warning Message */}
              <div className="text-center py-2">
                <p className="text-muted text-sm leading-relaxed">
                  Switching to <span className="text-cta font-medium">&quot;{newTaskTitle}&quot;</span> will interrupt your current focus session.
                </p>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex gap-3">
              <button
                onClick={onContinue}
                className="flex-1 px-4 py-3 rounded-btn border border-line text-ink hover:bg-bg transition-colors duration-150 flex items-center justify-center gap-2 font-medium"
              >
                <Play className="w-4 h-4" />
                Continue Current
              </button>
              <button
                onClick={onSwitch}
                className="flex-1 px-4 py-3 rounded-btn bg-red-600 hover:opacity-90 text-white transition-opacity duration-150 flex items-center justify-center gap-2 font-medium"
              >
                <StopCircle className="w-4 h-4" />
                Switch Task
              </button>
            </div>

            {/* Help Text */}
            <p className="text-xs text-muted text-center mt-3">
              Press <kbd className="px-1.5 py-0.5 bg-bg border border-line rounded text-muted">Esc</kbd> or click outside to continue current task
            </p>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
