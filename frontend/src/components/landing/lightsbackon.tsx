'use client';

import { useState } from 'react';
import Image from 'next/image';
import { motion, useReducedMotion } from 'framer-motion';
import { Github, ArrowRight } from 'lucide-react';
import { useAuth } from '@/contexts/authcontext';
import { useNotifications } from '@/contexts/notificationcontext';
import LaptopScreen from '@/components/shared/laptopscreen';
import { DESK_OBJECTS, desk1, DESK_IMG_RATIO, EDGE_FADE_MASK, DESK_DARK_BG } from '@/components/deskscene';

interface LightsBackOnProps {
  onNavigate: (view: string) => void;
}

// The page's closing beat: the desk scene returns, frozen (no hover, no
// parallax - this is the ending image, not another interactive moment),
// and the room lights fade back on as the section enters view - the exact
// reverse of HeroLightsOut at the top of the page. whileInView (not a
// manual IntersectionObserver) because it already does exactly what's
// needed: fire once, and if the section is already on screen at load
// (reload mid-page), it fires immediately without waiting on a scroll
// event.
export default function LightsBackOn({ onNavigate }: LightsBackOnProps) {
  const shouldReduceMotion = useReducedMotion();
  const [demoLoading, setDemoLoading] = useState(false);
  const { demoLogin } = useAuth();
  const { error: notifyError } = useNotifications();

  const handleTryDemo = async () => {
    setDemoLoading(true);
    try {
      await demoLogin();
      onNavigate('projects');
    } catch {
      notifyError('Demo unavailable', 'Could not start the demo right now. Please try again.', { variant: 'center', duration: 2600 });
    } finally {
      setDemoLoading(false);
    }
  };

  const viewport = { once: true, amount: 0.35 } as const;

  return (
    <section className="relative bg-page1-bg">
      {/* Desktop/tablet: the full desk returns, full-bleed */}
      <div className="hidden md:block relative overflow-hidden" style={{ height: '100vh', backgroundColor: DESK_DARK_BG }}>
        <div className="absolute left-1/2 top-1/2 h-full -translate-x-1/2 -translate-y-1/2" style={{ aspectRatio: DESK_IMG_RATIO }}>
          <div
            className="absolute inset-0"
            style={{
              maskImage: EDGE_FADE_MASK,
              WebkitMaskImage: EDGE_FADE_MASK,
              maskSize: '100% 100%',
              WebkitMaskSize: '100% 100%',
              maskRepeat: 'no-repeat',
              WebkitMaskRepeat: 'no-repeat',
            }}
          >
            <Image
              src={desk1}
              alt=""
              fill
              className="object-cover"
              style={{ filter: 'sepia(0.65) saturate(0.65) hue-rotate(-25deg) brightness(0.95)' }}
              quality={90}
              sizes="100vw"
            />
          </div>

          {/* The laptop - same matrix3d mapping onto the photo's own glass
              corners as the hero, showing the one calm, already-settled
              "ready" screen instead of the hero's boot+cycle demo. */}
          <div className="absolute z-20" style={{ top: '17.6%', left: '33%', width: '31.8%', height: '27.2%' }}>
            <LaptopScreen startPhase="ready" onReadyAction={handleTryDemo} />
          </div>

          {/* The 5 desk objects, frozen in their original places - no
              hover, no caption, no parallax. This is the page's closing
              image, not another interactive moment. */}
          {DESK_OBJECTS.map(object => (
            <div
              key={object.id}
              className="absolute"
              style={{
                top: object.position.top,
                left: object.position.left,
                right: object.position.right,
                width: object.position.width,
                height: object.position.height,
                transform: object.rotate ? `rotate(${object.rotate}deg)` : undefined,
              }}
            >
              <Image
                src={object.image}
                alt=""
                fill
                className="object-contain drop-shadow-[0_3px_6px_rgba(0,0,0,0.3)]"
                quality={90}
                sizes="(max-width: 1400px) 20vw, 280px"
              />
            </div>
          ))}
        </div>

        {/* "Lights back on" - reverse of HeroLightsOut: starts fully dark,
            fades out as this section enters view. Reduced motion shows the
            final (fully lit) state immediately - no overlay at all. */}
        {!shouldReduceMotion && (
          <motion.div
            className="pointer-events-none absolute inset-0 z-30 bg-page1-bg"
            initial={{ opacity: 1 }}
            whileInView={{ opacity: 0 }}
            viewport={viewport}
            transition={{ duration: 1.4, ease: 'easeInOut' }}
          />
        )}
      </div>

      {/* GitHub CTA below the desk */}
      <div className="hidden md:flex flex-col items-center gap-4 px-6 py-16 text-center">
        <a
          href="https://github.com/Saad647504/valex"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-btn border border-page1-line px-6 py-3 text-sm font-semibold text-page1-ink motion-safe:transition-colors motion-safe:duration-150 hover:bg-page1-surface"
        >
          <Github className="w-4 h-4" />
          View on GitHub
        </a>
      </div>

      {/* Mobile: laptop + buttons stacked - no desk photo, same standalone
          bezel treatment as the hero's own mobile laptop. */}
      <div className="md:hidden flex flex-col items-center gap-6 px-6 py-16">
        <div className="relative w-full" style={{ aspectRatio: '488 / 278' }}>
          <LaptopScreen startPhase="ready" onReadyAction={handleTryDemo} />
        </div>
        <div className="flex w-full max-w-xs flex-col gap-3">
          <button
            type="button"
            onClick={handleTryDemo}
            disabled={demoLoading}
            className="inline-flex items-center justify-center gap-2 rounded-btn bg-page1-amber px-6 py-3 text-sm font-bold text-page1-bg motion-safe:transition-opacity motion-safe:duration-150 hover:opacity-90 disabled:opacity-60"
          >
            {demoLoading ? 'Loading...' : 'Try demo'}
            <ArrowRight className="w-4 h-4" />
          </button>
          <a
            href="https://github.com/Saad647504/valex"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 rounded-btn border border-page1-line px-6 py-3 text-sm font-semibold text-page1-ink motion-safe:transition-colors motion-safe:duration-150 hover:bg-page1-surface"
          >
            <Github className="w-4 h-4" />
            View on GitHub
          </a>
        </div>
      </div>
    </section>
  );
}
