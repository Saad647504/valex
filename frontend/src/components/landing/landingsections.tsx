'use client';

import { useEffect, useRef, useState } from 'react';
import { Github, Zap, Clock, StickyNote, Users, CheckCircle2, ArrowRight } from 'lucide-react';
import { useAuth } from '@/contexts/authcontext';
import { useNotifications } from '@/contexts/notificationcontext';

interface LandingSectionsProps {
  onNavigate: (view: string) => void;
}

function Reveal({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) setVisible(true); },
      { threshold: 0.15 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Content is always legible even if the observer never fires (a screenshot
  // tool that doesn't dispatch real scroll/intersection events, JS being
  // slow to attach, etc.) - the "hidden" state is a subtle offset, not
  // actually hidden.
  return (
    <div
      ref={ref}
      className={`motion-safe:transition-all motion-safe:duration-slow motion-safe:ease-smooth ${
        visible ? 'opacity-100 translate-y-0' : 'opacity-80 translate-y-2'
      }`}
    >
      {children}
    </div>
  );
}

function SectionNumber({ n }: { n: string }) {
  return <div className="text-xs font-semibold tracking-widest text-muted uppercase mb-3">{n}</div>;
}

// A small static mockup built from the same tokens as the real board - not a
// generic illustration, and not a fake screenshot claiming to be something
// it isn't.
function BoardPreview() {
  const columns = [
    { name: 'To Do', tile: 'bg-pastel-lavender', tasks: ['Design the onboarding flow', 'Write release notes'] },
    { name: 'In Progress', tile: 'bg-pastel-yellow', tasks: ['Fix mobile nav overflow'] },
    { name: 'Done', tile: 'bg-pastel-mint', tasks: ['Ship v1.2', 'Migrate database'] },
  ];
  return (
    <div className="rounded-card border border-line bg-bg p-4 sm:p-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {columns.map(col => (
          <div key={col.name} className="rounded-card border border-line bg-surface p-3">
            <div className="flex items-center gap-2 mb-3">
              <span className={`h-4 w-4 rounded-btn ${col.tile}`} />
              <span className="text-xs font-semibold text-ink">{col.name}</span>
            </div>
            <div className="space-y-2">
              {col.tasks.map(t => (
                <div key={t} className="rounded-btn border border-line bg-bg px-2.5 py-2 text-xs text-ink">{t}</div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function LandingSections({ onNavigate }: LandingSectionsProps) {
  const { demoLogin } = useAuth();
  const { error: notifyError } = useNotifications();
  const [demoLoading, setDemoLoading] = useState(false);

  const handleTryDemo = async () => {
    setDemoLoading(true);
    try {
      await demoLogin();
      onNavigate('projects');
    } catch (e) {
      notifyError('Demo unavailable', 'Could not start the demo right now. Please try again.', { variant: 'center', duration: 2600 });
    } finally {
      setDemoLoading(false);
    }
  };

  return (
    <main className="bg-bg">
      {/* a. Headline */}
      <section className="max-w-6xl mx-auto px-6 py-16 md:py-32 text-center">
        <Reveal>
          <h1 className="font-heading font-extrabold tracking-tight text-ink text-4xl sm:text-5xl md:text-6xl leading-[1.05]">
            Valex &mdash; <span className="bg-accent px-2 rounded-btn">real-time</span> project boards for small teams
          </h1>
          <p className="mt-6 text-lg md:text-xl text-muted max-w-2xl mx-auto">
            Drag-and-drop tasks that sync instantly across everyone looking at the board.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <button
              onClick={handleTryDemo}
              disabled={demoLoading}
              className="rounded-btn bg-ink px-6 py-3 text-sm font-semibold text-white duration transition-opacity ease-smooth hover:opacity-90 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {demoLoading ? 'Loading demo...' : 'Try demo'}
            </button>
            <button
              onClick={() => onNavigate('login')}
              className="rounded-btn border border-line bg-surface px-6 py-3 text-sm font-semibold text-ink duration transition-colors ease-smooth hover:bg-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              Sign in
            </button>
            <a
              href="https://github.com/Saad647504/valex"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 rounded-btn border border-line bg-surface px-6 py-3 text-sm font-semibold text-ink duration transition-colors ease-smooth hover:bg-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Github className="w-4 h-4" />
              GitHub
            </a>
          </div>
        </Reveal>
      </section>

      {/* b. Real-time Kanban */}
      <section className="max-w-6xl mx-auto px-6 py-16 md:py-24">
        <Reveal>
          <SectionNumber n="01" />
          <h2 className="font-heading font-extrabold text-2xl md:text-4xl text-ink tracking-tight mb-3">Real-time. No refresh.</h2>
          <p className="text-muted mb-8 max-w-xl">Move a task and every teammate looking at the board sees it move too, over the same connection, not on their next page load.</p>
          <BoardPreview />
        </Reveal>
      </section>

      {/* c. Focus timer + Notes */}
      <section className="max-w-6xl mx-auto px-6 py-16 md:py-24">
        <Reveal>
          <SectionNumber n="02" />
          <h2 className="font-heading font-extrabold text-2xl md:text-4xl text-ink tracking-tight mb-8">Stay focused, capture ideas</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="rounded-card border border-line bg-surface p-6">
              <div className="w-10 h-10 rounded-card bg-pastel-yellow flex items-center justify-center mb-4">
                <Clock className="w-5 h-5 text-ink" />
              </div>
              <h3 className="font-heading font-bold text-ink mb-1.5">Focus timer</h3>
              <p className="text-muted text-sm">Pomodoro sessions tied to a specific task, with a history you can look back on.</p>
            </div>
            <div className="rounded-card border border-line bg-surface p-6">
              <div className="w-10 h-10 rounded-card bg-pastel-peach flex items-center justify-center mb-4">
                <StickyNote className="w-5 h-5 text-ink" />
              </div>
              <h3 className="font-heading font-bold text-ink mb-1.5">Quick notes</h3>
              <p className="text-muted text-sm">A place for the half-formed idea that isn't a task yet.</p>
            </div>
          </div>
        </Reveal>
      </section>

      {/* d. Progress/stats - only what the app actually tracks */}
      <section className="max-w-6xl mx-auto px-6 py-16 md:py-24">
        <Reveal>
          <SectionNumber n="03" />
          <h2 className="font-heading font-extrabold text-2xl md:text-4xl text-ink tracking-tight mb-8">What gets tracked</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
            {[
              { icon: CheckCircle2, title: 'Completion rate', body: 'How many of your tasks are actually getting done.' },
              { icon: Clock, title: 'Focus time', body: 'Time spent per task and per session, over the last week.' },
              { icon: Zap, title: 'AI estimates', body: 'An hours estimate for new tasks, from a real model call.' },
            ].map(item => (
              <div key={item.title} className="rounded-card border border-line bg-surface p-6">
                <div className="w-10 h-10 rounded-card bg-pastel-mint flex items-center justify-center mb-4">
                  <item.icon className="w-5 h-5 text-ink" />
                </div>
                <h3 className="font-heading font-bold text-ink mb-1.5">{item.title}</h3>
                <p className="text-muted text-sm">{item.body}</p>
              </div>
            ))}
          </div>
        </Reveal>
      </section>

      {/* e. Team */}
      <section className="max-w-6xl mx-auto px-6 py-16 md:py-24">
        <Reveal>
          <SectionNumber n="04" />
          <h2 className="font-heading font-extrabold text-2xl md:text-4xl text-ink tracking-tight mb-3">Invite your team</h2>
          <p className="text-muted mb-6 max-w-xl">Invite by email, assign a role, done. Owners, admins, members and viewers each see what they need to.</p>
          <div className="flex items-center -space-x-2">
            {['#e4defa', '#fdf0c4', '#d9f2e3', '#fde2d4'].map((bg, i) => (
              <div
                key={i}
                className="w-10 h-10 rounded-full border-2 border-bg flex items-center justify-center text-xs font-bold text-ink"
                style={{ backgroundColor: bg }}
              >
                <Users className="w-4 h-4" />
              </div>
            ))}
          </div>
        </Reveal>
      </section>

      {/* f. Built with */}
      <section className="max-w-6xl mx-auto px-6 py-16 md:py-24">
        <Reveal>
          <SectionNumber n="05" />
          <h2 className="font-heading font-extrabold text-2xl md:text-4xl text-ink tracking-tight mb-8">Built with</h2>
          <div className="flex flex-wrap gap-2.5">
            {['Next.js', 'TypeScript', 'Node / Express', 'Socket.IO', 'PostgreSQL', 'Prisma'].map(tech => (
              <span key={tech} className="rounded-full border border-line bg-surface px-4 py-2 text-sm font-medium text-ink">
                {tech}
              </span>
            ))}
          </div>
        </Reveal>
      </section>

      {/* g. Final CTA + footer */}
      <section className="max-w-6xl mx-auto px-6 py-16 md:py-32 text-center">
        <Reveal>
          <h2 className="font-heading font-extrabold text-2xl md:text-4xl text-ink tracking-tight mb-6">Get started</h2>
          <button
            onClick={() => onNavigate('login')}
            className="inline-flex items-center gap-2 rounded-btn bg-ink px-6 py-3 text-sm font-semibold text-white duration transition-opacity ease-smooth hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            Create an account
            <ArrowRight className="w-4 h-4" />
          </button>
        </Reveal>
      </section>

      <footer className="border-t border-line">
        <div className="max-w-6xl mx-auto px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-muted">
          <span>Built by Saad Bachaoui</span>
          <a
            href="https://github.com/Saad647504/valex"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2 text-ink hover:text-muted duration transition-colors ease-smooth"
          >
            <Github className="w-4 h-4" />
            GitHub
          </a>
        </div>
      </footer>
    </main>
  );
}
