'use client';

import { Github } from 'lucide-react';
import FeaturesBento from '@/components/landing/featuresbento';
import BuiltWith from '@/components/landing/builtwith';
import GetStarted from '@/components/landing/getstarted';

interface LandingSectionsProps {
  onNavigate: (view: string) => void;
}

export default function LandingSections({ onNavigate }: LandingSectionsProps) {
  return (
    <main className="bg-page1-bg">
      <FeaturesBento />
      <BuiltWith />
      <GetStarted onNavigate={onNavigate} />

      <footer className="border-t border-page1-line">
        <div className="max-w-6xl mx-auto px-6 py-6 flex items-center justify-between gap-4 text-sm">
          <span className="font-heading font-extrabold tracking-tight text-page1-ink">VALEX</span>
          <div className="flex items-center gap-4 text-page1-muted">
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
        </div>
      </footer>
    </main>
  );
}
