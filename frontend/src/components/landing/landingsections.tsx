'use client';

import { useEffect, useRef, useState } from 'react';
import { Github, Zap, Clock, StickyNote, Users, CheckCircle2, ArrowRight } from 'lucide-react';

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
  return <div className="text-xs font-semibold tracking-widest text-page1-muted uppercase mb-3">{n}</div>;
}

export default function LandingSections({ onNavigate }: LandingSectionsProps) {
  return (
    <main className="bg-page1-bg">
      {/* c. Focus timer + Notes */}
      <section className="max-w-6xl mx-auto px-6 py-16 md:py-24">
        <Reveal>
          <SectionNumber n="02" />
          <h2 className="font-heading font-extrabold text-2xl md:text-4xl text-page1-ink tracking-tight mb-8">Stay focused, capture ideas</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="rounded-card border border-page1-line bg-page1-surface p-6">
              <div className="w-10 h-10 rounded-card bg-page1-amber/10 flex items-center justify-center mb-4">
                <Clock className="w-5 h-5 text-page1-amber" />
              </div>
              <h3 className="font-heading font-bold text-page1-ink mb-1.5">Focus timer</h3>
              <p className="text-page1-muted text-sm">Pomodoro sessions tied to a specific task, with a history you can look back on.</p>
            </div>
            <div className="rounded-card border border-page1-line bg-page1-surface p-6">
              <div className="w-10 h-10 rounded-card bg-page1-amber/10 flex items-center justify-center mb-4">
                <StickyNote className="w-5 h-5 text-page1-amber" />
              </div>
              <h3 className="font-heading font-bold text-page1-ink mb-1.5">Quick notes</h3>
              <p className="text-page1-muted text-sm">A place for the half-formed idea that isn&apos;t a task yet.</p>
            </div>
          </div>
        </Reveal>
      </section>

      {/* d. Progress/stats - only what the app actually tracks */}
      <section className="max-w-6xl mx-auto px-6 py-16 md:py-24">
        <Reveal>
          <SectionNumber n="03" />
          <h2 className="font-heading font-extrabold text-2xl md:text-4xl text-page1-ink tracking-tight mb-8">What gets tracked</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
            {[
              { icon: CheckCircle2, title: 'Completion rate', body: 'How many of your tasks are actually getting done.' },
              { icon: Clock, title: 'Focus time', body: 'Time spent per task and per session, over the last week.' },
              { icon: Zap, title: 'AI estimates', body: 'An hours estimate for new tasks, from a real model call.' },
            ].map(item => (
              <div key={item.title} className="rounded-card border border-page1-line bg-page1-surface p-6">
                <div className="w-10 h-10 rounded-card bg-page1-amber/10 flex items-center justify-center mb-4">
                  <item.icon className="w-5 h-5 text-page1-amber" />
                </div>
                <h3 className="font-heading font-bold text-page1-ink mb-1.5">{item.title}</h3>
                <p className="text-page1-muted text-sm">{item.body}</p>
              </div>
            ))}
          </div>
        </Reveal>
      </section>

      {/* e. Team */}
      <section id="how-it-works" className="max-w-6xl mx-auto px-6 py-16 md:py-24">
        <Reveal>
          <SectionNumber n="04" />
          <h2 className="font-heading font-extrabold text-2xl md:text-4xl text-page1-ink tracking-tight mb-3">Invite your team</h2>
          <p className="text-page1-muted mb-6 max-w-xl">Invite by email, assign a role, done. Owners, admins, members and viewers each see what they need to.</p>
          <div className="flex items-center -space-x-2">
            {[0, 1, 2, 3].map(i => (
              <div
                key={i}
                className="w-10 h-10 rounded-full border-2 border-page1-bg bg-page1-amber/15 flex items-center justify-center text-xs font-bold text-page1-amber"
              >
                <Users className="w-4 h-4" />
              </div>
            ))}
          </div>
        </Reveal>
      </section>

      {/* f. Built with */}
      <section id="built-with" className="max-w-6xl mx-auto px-6 py-16 md:py-24">
        <Reveal>
          <SectionNumber n="05" />
          <h2 className="font-heading font-extrabold text-2xl md:text-4xl text-page1-ink tracking-tight mb-8">Built with</h2>
          <div className="flex flex-wrap gap-2.5">
            {['Next.js', 'TypeScript', 'Node / Express', 'Socket.IO', 'PostgreSQL', 'Prisma'].map(tech => (
              <span key={tech} className="rounded-full border border-page1-line bg-page1-surface px-4 py-2 text-sm font-medium text-page1-ink">
                {tech}
              </span>
            ))}
          </div>
        </Reveal>
      </section>

      {/* g. Final CTA + footer */}
      <section className="max-w-6xl mx-auto px-6 py-16 md:py-32 text-center">
        <Reveal>
          <h2 className="font-heading font-extrabold text-2xl md:text-4xl text-page1-ink tracking-tight mb-6">Get started</h2>
          <button
            onClick={() => onNavigate('login')}
            className="inline-flex items-center gap-2 rounded-btn bg-page1-amber px-6 py-3 text-sm font-semibold text-page1-bg duration transition-opacity ease-smooth hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-page1-amber"
          >
            Create an account
            <ArrowRight className="w-4 h-4" />
          </button>
        </Reveal>
      </section>

      <footer className="border-t border-page1-line">
        <div className="max-w-6xl mx-auto px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-page1-muted">
          <span>Built by Saad Bachaoui</span>
          <a
            href="https://github.com/Saad647504/valex"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2 text-page1-ink hover:text-page1-muted duration transition-colors ease-smooth"
          >
            <Github className="w-4 h-4" />
            GitHub
          </a>
        </div>
      </footer>
    </main>
  );
}
