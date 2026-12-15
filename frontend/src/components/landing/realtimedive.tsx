'use client';

import { cloneElement, isValidElement, useEffect, useRef, useState } from 'react';
import { motion, useScroll, useTransform, useSpring, useMotionValueEvent, useReducedMotion } from 'framer-motion';
import { MousePointer2, MessageSquare } from 'lucide-react';
import { THEME } from '@/components/herolaptop/theme';

const EASE = [0.22, 1, 0.36, 1] as const;
const LOOP_SECONDS = 5;

// ============================================================================
// Section 01 content - fully time-based (not scroll-scrubbed). Rendered twice:
// once (inactive, static) inside the dive's FLIP-grown preview, once (active,
// looping) as the real section below. Being the exact same component for
// both is what makes the handoff at the end of the dive read as continuous
// instead of a cut between two different-looking things.
// ============================================================================

const PRIORITY_PASTEL_BG: Record<string, string> = { high: THEME.pastel.peach, medium: THEME.pastel.yellow, low: THEME.pastel.mint };
const PRIORITY_PASTEL_INK: Record<string, string> = { high: THEME.pastelInk.peach, medium: THEME.pastelInk.yellow, low: THEME.pastelInk.mint };
const LABEL_PASTEL: Record<string, { bg: string; ink: string }> = {
  frontend: { bg: THEME.pastel.lavender, ink: THEME.pastelInk.lavender },
  backend: { bg: THEME.pastel.mint, ink: THEME.pastelInk.mint },
  design: { bg: THEME.pastel.peach, ink: THEME.pastelInk.peach },
};

function Avatar({ initials, size = 22 }: { initials: string; size?: number }) {
  return (
    <span
      className="flex flex-shrink-0 items-center justify-center rounded-full font-bold text-white"
      style={{ width: size, height: size, fontSize: size * 0.4, background: THEME.amber }}
    >
      {initials}
    </span>
  );
}

interface CardData {
  id: string;
  title: string;
  priority: 'high' | 'medium' | 'low';
  label: 'frontend' | 'backend' | 'design';
  assignee: string;
  due: string;
  comments: number;
}

const MAYA_BOARD: Record<string, CardData[]> = {
  'To Do': [
    { id: 'c1', title: 'Design onboarding flow', priority: 'medium', label: 'design', assignee: 'AM', due: 'Oct 12', comments: 2 },
  ],
  'In Progress': [
    { id: 'c2', title: 'Refactor auth middleware', priority: 'medium', label: 'backend', assignee: 'JD', due: 'Oct 11', comments: 1 },
  ],
  Done: [
    { id: 'c3', title: 'Ship v1.2', priority: 'low', label: 'frontend', assignee: 'AM', due: 'Oct 8', comments: 4 },
  ],
};

const DRAGGED_CARD: CardData = { id: 'drag', title: 'Fix mobile nav overflow', priority: 'high', label: 'frontend', assignee: 'SK', due: 'Oct 9', comments: 3 };

function MiniCard({ card, style }: { card: CardData; style?: React.CSSProperties }) {
  const label = LABEL_PASTEL[card.label];
  return (
    <div
      className="rounded-[8px] p-2.5"
      style={{ background: THEME.surface, border: `1px solid ${THEME.line}`, boxShadow: '0 1px 3px rgba(26,26,26,0.05)', ...style }}
    >
      <div className="text-[12px] font-semibold leading-snug" style={{ color: THEME.ink }}>{card.title}</div>
      <div className="mt-1.5 flex items-center gap-1">
        <span className="rounded-full px-1.5 py-0.5 text-[9px] font-bold capitalize" style={{ background: PRIORITY_PASTEL_BG[card.priority], color: PRIORITY_PASTEL_INK[card.priority] }}>
          {card.priority}
        </span>
        <span className="rounded-full px-1.5 py-0.5 text-[9px] font-semibold capitalize" style={{ background: label.bg, color: label.ink }}>
          {card.label}
        </span>
      </div>
      <div className="mt-1.5 flex items-center justify-between">
        <span className="text-[10px]" style={{ color: THEME.muted }}>{card.due}</span>
        <div className="flex items-center gap-2">
          <span className="flex items-center gap-0.5 text-[10px]" style={{ color: THEME.muted }}>
            <MessageSquare size={10} />
            {card.comments}
          </span>
          <Avatar initials={card.assignee} size={16} />
        </div>
      </div>
    </div>
  );
}

const COLUMN_META: { name: string; dot: string }[] = [
  { name: 'To Do', dot: THEME.pastel.lavender },
  { name: 'In Progress', dot: THEME.pastel.yellow },
  { name: 'Done', dot: THEME.pastel.mint },
];

function BrowserWindow({
  name,
  initials,
  children,
}: {
  name: string;
  initials: string;
  children: React.ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-xl" style={{ background: THEME.bg, border: `1px solid ${THEME.line}`, boxShadow: '0 20px 50px rgba(26,26,26,0.1)' }}>
      <div className="flex items-center gap-2 px-3 py-2" style={{ background: THEME.surfaceAlt, borderBottom: `1px solid ${THEME.line}` }}>
        <span className="h-2.5 w-2.5 rounded-full" style={{ background: '#ff5f57' }} />
        <span className="h-2.5 w-2.5 rounded-full" style={{ background: '#febc2e' }} />
        <span className="h-2.5 w-2.5 rounded-full" style={{ background: '#28c840' }} />
        <div className="ml-2 flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1" style={{ background: THEME.surface, border: `1px solid ${THEME.line}` }}>
          <Avatar initials={initials} size={14} />
          <span className="text-[11px] font-medium" style={{ color: THEME.muted }}>{name}&apos;s board</span>
        </div>
      </div>
      <div className="p-3" style={{ fontFamily: 'Inter, system-ui, sans-serif' }}>
        {children}
      </div>
    </div>
  );
}

function BoardColumns({
  board,
  extra,
}: {
  board: Record<string, CardData[]>;
  /* Animated card rendered as a normal flow item appended to a specific
     column's own card list (not a separately absolutely-positioned overlay
     with guessed coordinates) - guarantees it always sits exactly where a
     real card in that column would, at any viewport width. */
  extra?: Partial<Record<string, React.ReactNode>>;
}) {
  return (
    <div className="grid grid-cols-3 gap-2.5">
      {COLUMN_META.map(col => (
        <div key={col.name} className="flex flex-col gap-1.5 rounded-lg p-2" style={{ background: THEME.surfaceAlt, border: `1px solid ${THEME.line}` }}>
          <div className="flex items-center gap-1.5 px-1 text-[10px] font-semibold" style={{ color: THEME.muted }}>
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: col.dot }} />
            {col.name}
          </div>
          <div className="flex flex-col gap-1.5">
            {board[col.name]?.map(card => <MiniCard key={card.id} card={card} />)}
            {extra?.[col.name]}
          </div>
        </div>
      ))}
    </div>
  );
}

// ---- Live activity feed (right of the headline) ----

const ACTIVITY_ENTRIES = [
  "Maya moved ‘Ship v1.2’ to Done",
  'Jordan is typing…',
  '3 people online',
];

function LiveActivityCard({ active }: { active: boolean }) {
  const [visibleCount, setVisibleCount] = useState(active ? ACTIVITY_ENTRIES.length : 1);

  useEffect(() => {
    if (!active) { setVisibleCount(1); return; }
    setVisibleCount(1);
    const timers = ACTIVITY_ENTRIES.map((_, i) => setTimeout(() => setVisibleCount(i + 2), 700 + i * 900));
    return () => timers.forEach(clearTimeout);
  }, [active]);

  return (
    <div className="w-full max-w-[280px] rounded-xl p-4" style={{ background: THEME.surface, border: `1px solid ${THEME.line}`, boxShadow: '0 10px 30px rgba(26,26,26,0.08)' }}>
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: THEME.muted }}>Live activity</span>
        <span className="flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold" style={{ background: THEME.amberSoft, color: THEME.amber }}>
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: THEME.amber }} />
          Live
        </span>
      </div>
      <div className="mt-3 flex flex-col gap-2">
        {ACTIVITY_ENTRIES.slice(0, visibleCount).map((text, i) => (
          <motion.div
            key={text}
            initial={active ? { opacity: 0, y: 6 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: EASE }}
            className="text-[12px]"
            style={{ color: i === visibleCount - 1 ? THEME.ink : THEME.muted }}
          >
            {text}
          </motion.div>
        ))}
      </div>
      <div className="mt-3 flex items-center -space-x-1.5 border-t pt-3" style={{ borderColor: THEME.line }}>
        {['M', 'J', 'S'].map(i => <Avatar key={i} initials={i} size={20} />)}
        <span className="pl-2.5 text-[11px]" style={{ color: THEME.muted }}>3 people online</span>
      </div>
    </div>
  );
}

// ---- Ambient cursor + drag/sync choreography (time-based loop) ----

function AmbientCursor({ name, color, path, offset = 0 }: { name: string; color: string; path: { x: number; y: number }[]; offset?: number }) {
  return (
    <motion.div
      className="pointer-events-none absolute left-8 top-16 z-20 flex items-center gap-1"
      animate={{ x: path.map(p => p.x), y: path.map(p => p.y) }}
      transition={{ duration: LOOP_SECONDS, repeat: Infinity, ease: 'easeInOut', delay: offset }}
    >
      <MousePointer2 size={14} color={color} fill={color} />
      <span className="whitespace-nowrap rounded-full px-1.5 py-0.5 text-[9px] font-bold text-white" style={{ background: color }}>{name}</span>
    </motion.div>
  );
}

// A single SVG stroke animation carries the "synced" light across the seam -
// one element instead of a handful of separately-animated particles. Uses a
// 0-100 viewBox so the path's own coordinates behave like percentages
// without needing % units in `d`, which SVG path data doesn't support.
function SyncStream({ active }: { active: boolean }) {
  return (
    <svg
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
      style={{ zIndex: 15 }}
    >
      <defs>
        <linearGradient id="syncStreamGrad" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor={THEME.amber} stopOpacity="0" />
          <stop offset="50%" stopColor={THEME.amber} stopOpacity="1" />
          <stop offset="100%" stopColor={THEME.amber} stopOpacity="0" />
        </linearGradient>
      </defs>
      <motion.path
        d="M 46 54 Q 50 46 54 54"
        fill="none"
        stroke="url(#syncStreamGrad)"
        strokeWidth={0.6}
        strokeLinecap="round"
        strokeDasharray="8 80"
        vectorEffect="non-scaling-stroke"
        animate={active ? { strokeDashoffset: [8, -88], opacity: [0, 1, 1, 0] } : { opacity: 0 }}
        transition={active ? { duration: LOOP_SECONDS, repeat: Infinity, ease: 'linear', times: [0, 0.54, 0.6, 0.66] } : { duration: 0.3 }}
      />
    </svg>
  );
}

function Section01Content({ active }: { active: boolean }) {
  // Column pitch (In Progress -> Done) measured live from the real grid,
  // not a hardcoded px guess - the grid is percentage-based, so the pitch
  // changes with viewport width and a fixed number drifts off target.
  const mayaBoardRef = useRef<HTMLDivElement>(null);
  const [travelX, setTravelX] = useState(150);

  useEffect(() => {
    const measure = () => {
      const cols = mayaBoardRef.current?.querySelectorAll(':scope .grid > div');
      if (!cols || cols.length < 3) return;
      const inProgress = cols[1].getBoundingClientRect();
      const done = cols[2].getBoundingClientRect();
      setTravelX(done.left - inProgress.left);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  // Maya's card: sits in "In Progress" at rest, drags down into "Done"
  // across the loop, then resets for the next cycle.
  // The card must return home before the loop repeats. Returning while still
  // invisible (0.90->0.94) keeps that reset masked the same way the initial
  // drag-to-Done is masked - otherwise it reads as the card un-dragging itself.
  const dragX = active ? [0, 0, travelX, travelX, travelX, 0, 0] : 0;
  const dragY = active ? [0, 0, 54, 54, 54, 0, 0] : 0;
  const dragOpacity = active ? [1, 1, 1, 0, 0, 0, 1] : 1;
  const dragScale = active ? [1, 1.04, 1.02, 0.9, 0.9, 0.9, 1] : 1;
  const dragTimes = [0, 0.2, 0.42, 0.48, 0.90, 0.94, 1];
  // A single shared `ease` warps overall progress before sampling the
  // keyframe table, which desyncs x/y from opacity across segments. An
  // array (one ease per segment) keeps each segment's interpolation
  // independent so position and opacity move in lockstep within a segment.
  const DRAG_EASE: (typeof EASE | 'linear')[] = [EASE, EASE, EASE, 'linear', EASE, EASE];

  const jordanCardOpacity = active ? [0, 0, 0, 0, 1, 1] : 1;
  const jordanCardScale = active ? [0.85, 0.85, 0.85, 0.85, 1, 1] : 1;
  const jordanTimes = [0, 0.48, 0.5, 0.56, 0.62, 1];

  const flashOpacity = active ? [0, 0, 0, 1, 0, 0] : 0;
  const flashTimes = [0, 0.56, 0.6, 0.66, 0.78, 1];

  return (
    <div className="flex w-full flex-col px-6 py-12 md:px-16 md:py-20" style={{ background: THEME.bg }}>
      <div className="flex flex-col items-start justify-between gap-8 md:flex-row md:items-center">
        <div>
          <h2 className="font-heading text-[2.4rem] font-extrabold leading-[1.1] tracking-tight md:text-[3.6rem]">
            <span className="block" style={{ color: THEME.ink }}>Real-time.</span>
            <span className="block" style={{ color: THEME.amber }}>No refresh.</span>
          </h2>
          <p className="mt-3 max-w-md text-[15px]" style={{ color: THEME.muted }}>
            Every change shows up for your whole team instantly.
          </p>
        </div>
        <LiveActivityCard active={active} />
      </div>

      <div className="relative mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 md:gap-8">
        <div className="relative" ref={mayaBoardRef}>
          <BrowserWindow name="Maya" initials="M">
            <BoardColumns
              board={MAYA_BOARD}
              extra={{
                'In Progress': (
                  <motion.div
                    animate={{ x: dragX, y: dragY, opacity: dragOpacity, scale: dragScale }}
                    transition={{ duration: LOOP_SECONDS, repeat: Infinity, ease: DRAG_EASE, times: dragTimes }}
                  >
                    <MiniCard card={DRAGGED_CARD} style={{ boxShadow: '0 10px 22px rgba(26,26,26,0.16)' }} />
                  </motion.div>
                ),
              }}
            />
          </BrowserWindow>
          <AmbientCursor name="Maya" color={THEME.amber} path={[
            { x: 0, y: 0 }, { x: 8, y: -4 }, { x: 40, y: 30 }, { x: 40, y: 30 }, { x: 10, y: 6 }, { x: 0, y: 0 },
          ]} />
        </div>

        <div className="relative">
          <BrowserWindow name="Jordan" initials="J">
            <BoardColumns
              board={MAYA_BOARD}
              extra={{
                Done: (
                  <motion.div
                    className="relative"
                    animate={{ opacity: jordanCardOpacity, scale: jordanCardScale }}
                    transition={{ duration: LOOP_SECONDS, repeat: Infinity, ease: EASE, times: jordanTimes }}
                  >
                    <motion.div
                      className="absolute -inset-1 rounded-[10px]"
                      animate={{ opacity: flashOpacity }}
                      transition={{ duration: LOOP_SECONDS, repeat: Infinity, ease: EASE, times: flashTimes }}
                      style={{ background: THEME.amberSoft }}
                    />
                    <MiniCard card={DRAGGED_CARD} />
                  </motion.div>
                ),
              }}
            />
          </BrowserWindow>
          <AmbientCursor name="Jordan" color="#6b8f9e" offset={0.6} path={[
            { x: 0, y: 0 }, { x: -10, y: 8 }, { x: 10, y: -6 }, { x: 0, y: 10 }, { x: -6, y: 0 }, { x: 0, y: 0 },
          ]} />
        </div>

        <SyncStream active={active} />
      </div>

      <div className="mt-6 flex justify-center">
        <span className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-semibold" style={{ background: THEME.amberSoft, color: THEME.amber }}>
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: THEME.amber }} />
          Synced instantly
        </span>
      </div>
    </div>
  );
}

function Section01Real() {
  const ref = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => setActive(entry.isIntersecting), { threshold: 0.3 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={ref} id="features">
      <Section01Content active={active} />
    </div>
  );
}

// ============================================================================
// "Lights out, screen opens" - the room goes dark (opacity-only overlay,
// static mask hole over the laptop screen so only the screen's own glow
// stays lit), then a plain circle grows from the screen's position to cover
// the viewport (transform:scale only), then section 01's content fades in
// on top of it. The desk itself never scales or moves. Only `scale` and
// `opacity` are animated here - every value is a MotionValue derived from
// the spring-smoothed scroll progress, so scrolling through this section
// never triggers a React re-render (the one thing that made the previous
// version of this transition laggy: a setState fired on every scroll frame).
// ============================================================================

interface Rect { left: number; top: number; width: number; height: number }

function useLaptopScreenRect() {
  const [rect, setRect] = useState<Rect | null>(null);
  const [viewport, setViewport] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const measure = () => {
      const el = document.querySelector('[data-laptop-screen-anchor]');
      if (el) {
        const r = el.getBoundingClientRect();
        setRect({ left: r.left, top: r.top, width: r.width, height: r.height });
      }
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  return { rect, viewport };
}

function DesktopDive({ childElement }: { childElement: React.ReactElement }) {
  const sectionRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: sectionRef, offset: ['start start', 'end end'] });
  // Soft spring so the whole transition glides rather than tracking the raw
  // wheel delta 1:1 - a gentle stiffness/damping pair reads as "floaty", not
  // laggy, and rewinds symmetrically on scroll up for free (it's just a
  // function of the current scroll position, no direction-dependent state).
  const p = useSpring(scrollYProgress, { stiffness: 90, damping: 20, mass: 0.5 });

  const { rect, viewport } = useLaptopScreenRect();

  // The hero's own idle float/parallax/laptop-cycle pause flag - this is the
  // ONLY state in this whole component, and it's edge-triggered: the
  // `change` listener fires every scroll frame (that's inherent to
  // subscribing to a motion value), but the ref check below means
  // setTransitionActive only actually runs on the two real crossings
  // (entering/leaving the active range), not 60 times a second.
  const [transitionActive, setTransitionActive] = useState(false);
  const transitionActiveRef = useRef(false);
  useMotionValueEvent(scrollYProgress, 'change', v => {
    const next = v > 0.001 && v < 0.999;
    if (next !== transitionActiveRef.current) {
      transitionActiveRef.current = next;
      setTransitionActive(next);
    }
  });

  // Snap to the nearer end if the visitor stops scrolling mid-transition -
  // only while actual scroll position is still within this section's own
  // range, so it never fights normal scrolling once past it.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const onScroll = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const raw = scrollYProgress.get();
        const diveHeight = window.innerHeight;
        if (window.scrollY > diveHeight + 4) return;
        if (raw > 0.04 && raw < 0.96) {
          const target = raw < 0.5 ? 0 : diveHeight;
          window.scrollTo({ top: target, behavior: 'smooth' });
        }
      }, 160);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); clearTimeout(timer); };
  }, [scrollYProgress]);

  // will-change scoped per-layer to its own active phase (plus a small
  // buffer), not one blanket value spanning the whole 0-1 range - each of
  // these layers was otherwise holding its own dedicated GPU compositing
  // layer for the ENTIRE transition, including the stretches where that
  // specific layer isn't even changing. Still bound directly into style as
  // a MotionValue, so none of this causes a React re-render.
  const darkWillChange = useTransform(p, v => (v > 0.001 && v < 0.42 ? 'opacity' : 'auto'));
  const circleWillChange = useTransform(p, v => (v > 0.38 && v < 0.999 ? 'transform, opacity' : 'auto'));

  // Phase 1 (0 -> 0.4): the room goes dark. Opacity only; the mask hole
  // itself is a static property (computed once per measurement, not
  // animated frame-to-frame), so it doesn't cost anything extra per frame.
  const darkOpacity = useTransform(p, [0, 0.4], [0, 0.96]);
  const maskStyle = rect && viewport.w > 0 && viewport.h > 0
    ? (() => {
        const cx = ((rect.left + rect.width / 2) / viewport.w) * 100;
        const cy = ((rect.top + rect.height / 2) / viewport.h) * 100;
        const rx = (rect.width / 2 / viewport.w) * 100 * 1.25;
        const ry = (rect.height / 2 / viewport.h) * 100 * 1.25;
        const mask = `radial-gradient(ellipse ${rx}% ${ry}% at ${cx}% ${cy}%, transparent 0%, transparent 55%, black 100%)`;
        return { maskImage: mask, WebkitMaskImage: mask };
      })()
    : {};

  // Phase 2 (0.4 -> 1): the glow opens, then stays fully open through the
  // handoff below - a circle sized to the screen's own diagonal (so it
  // fully covers the rectangular screen hole at scale 1) scales up via
  // transform only. The target scale is sized to the FARTHEST viewport
  // corner from the circle's own center (the laptop screen's position,
  // which sits off-center), not simply half the viewport's diagonal - the
  // circle is centered on the screen, not on the viewport, so sizing it to
  // only the viewport's own diagonal left the corners farthest from the
  // screen uncovered (visible as black triangles at the two bottom
  // corners, since the screen sits in the upper half of the scene).
  const circleBase = rect ? Math.sqrt(rect.width ** 2 + rect.height ** 2) : 0;
  const circleCenterX = rect ? rect.left + rect.width / 2 : 0;
  const circleCenterY = rect ? rect.top + rect.height / 2 : 0;
  const maxCornerDistance = viewport.w > 0 && viewport.h > 0
    ? Math.max(
        Math.hypot(0 - circleCenterX, 0 - circleCenterY),
        Math.hypot(viewport.w - circleCenterX, 0 - circleCenterY),
        Math.hypot(0 - circleCenterX, viewport.h - circleCenterY),
        Math.hypot(viewport.w - circleCenterX, viewport.h - circleCenterY),
      )
    : 0;
  // *2 (max corner distance is the radius the circle needs; circleBase is
  // a diameter) and a small safety margin against sub-pixel rounding.
  const circleTargetScale = circleBase > 0 ? (maxCornerDistance * 2 * 1.02) / circleBase : 1;
  const circleScale = useTransform(p, [0.4, 0.85], [1, circleTargetScale]);
  // Hard gate, not just a clamped scale: `scale` at p<=0.4 is 1 (screen
  // size), not 0, so without this the circle would sit fully opaque and
  // screen-sized at rest - correct in isolation, but a measurement race
  // (rect briefly wrong before/during hydration) could size it very
  // differently. Opacity 0 below 0.4 means nothing is visible regardless
  // of what `scale`/`circleBase` happen to read before that point. Stays
  // at full opacity (not fading out) through 1 - it hands off directly to
  // Section01Real's own identical background color below, not to a fade.
  const circleOpacity = useTransform(p, latest => (latest > 0.4 ? 1 : 0));

  return (
    <section ref={sectionRef} className="relative" style={{ height: '200vh' }}>
      <div className="sticky top-0 h-screen w-full overflow-hidden" style={{ background: THEME.bg }}>
        {/* The desk itself - stays completely still, no scaling. Only its
            own internal idle-float/parallax/laptop-cycle animations pause
            while this transition is mid-progress (via the existing
            `paused` prop), so they aren't competing with the circle/overlay
            for compositor time. */}
        {cloneElement(childElement, { paused: transitionActive })}

        {/* Phase 1 - lights out. Explicit z-index (well below the hero's
            own header at z-40) so the nav is never ambiguous about sitting
            on top of these layers, regardless of stacking contexts any of
            them pick up from `will-change`/`transform`. */}
        <motion.div
          className="pointer-events-none absolute inset-0"
          style={{ zIndex: 20, opacity: darkOpacity, background: '#000', willChange: darkWillChange, ...maskStyle }}
        />

        {/* Phase 2 - the glow opens, covering the full viewport (corner to
            corner) by the time it hands off to Section01Real below, which
            starts at exactly this point in the scroll with zero gap (see
            the -100vh margin on Section01Real) and shares this exact
            background color - there is no separate "section 01 preview"
            here anymore (that was a second, duplicate mount of section 01,
            with its own always-opaque background showing at rest - this
            circle is the ONLY section-01-colored thing rendered while
            pinned; the real content only ever exists once, below). */}
        {circleBase > 0 && (
          <motion.div
            className="pointer-events-none absolute rounded-full"
            style={{
              zIndex: 21,
              left: circleCenterX - circleBase / 2,
              top: circleCenterY - circleBase / 2,
              width: circleBase,
              height: circleBase,
              background: THEME.bg,
              opacity: circleOpacity,
              scale: circleScale,
              willChange: circleWillChange,
            }}
          />
        )}
      </div>
    </section>
  );
}

// Phones: no pin, no scroll-linked transition - just the hero, then section
// 01 fading up into view as it's scrolled to (a plain IntersectionObserver
// reveal, not tied to scroll position per frame).
function MobilePreview() {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) setVisible(true); }, { threshold: 0.15 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <motion.div
      ref={ref}
      initial={{ opacity: 0, y: 16 }}
      animate={visible ? { opacity: 1, y: 0 } : undefined}
      transition={{ duration: 0.5, ease: EASE }}
    >
      <Section01Real />
    </motion.div>
  );
}

function MobileDive({ childElement }: { childElement: React.ReactElement }) {
  return (
    <>
      {cloneElement(childElement, { paused: false })}
      <MobilePreview />
    </>
  );
}

// Reduced motion: instant crossfade, no pin, no movement.
function ReducedMotionFallback({ childElement }: { childElement: React.ReactElement }) {
  return (
    <>
      {cloneElement(childElement, { paused: false })}
      <Section01Real />
    </>
  );
}

export default function RealtimeDive({ children }: { children: React.ReactNode }) {
  const shouldReduceMotion = useReducedMotion();
  const [isDesktop, setIsDesktop] = useState<boolean | null>(null);

  useEffect(() => {
    const mql = window.matchMedia('(min-width: 768px)');
    setIsDesktop(mql.matches);
    const handler = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    mql.addEventListener('change', handler);
    return () => mql.removeEventListener('change', handler);
  }, []);

  if (!isValidElement(children)) return <>{children}</>;

  if (shouldReduceMotion) {
    return <ReducedMotionFallback childElement={children} />;
  }

  if (isDesktop) {
    return (
      <>
        <DesktopDive childElement={children} />
        {/* -100vh pulls this up to start exactly where the pinned section's
            sticky child releases (a 200vh section with a 100vh sticky
            child always leaves a trailing gap equal to the sticky child's
            own height - the pin releases at scroll = sectionHeight -
            viewportHeight, but the next sibling in normal flow doesn't
            start until sectionHeight, a full extra viewport later). Without
            this, scrolling through that gap revealed the hero's own
            scrolled-away photo corners and empty space before section 01
            arrived - this closes that gap to exactly zero, so the circle
            hands off directly to section 01's own (same-colored)
            background with nothing from the hero ever visible between
            them. */}
        <div style={{ marginTop: '-100vh' }}>
          <Section01Real />
        </div>
      </>
    );
  }
  return <MobileDive childElement={children} />;
}
