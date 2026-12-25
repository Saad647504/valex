'use client';

import { useEffect, useRef } from 'react';
import { useDemoState, useDemoStore } from '@/data';
import { useAppRouter } from '../router/useapprouter';
import type { ViewId } from '../router/routes';
import { createDeskEngine, type DeskEngine, type DeskOpt } from '../desk/deskengine';
import { DESK_OBJECTS } from '../desk/deskdata';

const VIEW_TO_DESK_KEY: Partial<Record<ViewId, string>> = {
  board: 'board',
  focus: 'focus',
  ai: 'ai',
  analytics: 'stats',
  notes: 'notes',
};

export default function DeskView() {
  const { route, navigate } = useAppRouter();
  const state = useDemoState();
  const store = useDemoStore();
  const rootRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<DeskEngine | null>(null);
  const prevViewRef = useRef<ViewId>(route.view);
  const initialViewRef = useRef<ViewId>(route.view);

  useEffect(() => {
    if (route.view === 'desk') document.title = 'Valex';
  }, [route.view]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    // #home's `hidden` attribute is owned by the engine from here on (it
    // only flips at the end of the camera-flight animation) - React must
    // never re-touch it after this, or it would hide the desk instantly
    // instead of letting the flight play.
    root.hidden = initialViewRef.current !== 'desk';
    const engine = createDeskEngine(root, {
      getState: () => store.getSnapshot(),
      reducedMotion: () => store.getSnapshot().settings.reducedMotion,
    });
    engineRef.current = engine;
    engine.setOpt(state.settings.deskTheme);
    return () => {
      engine.destroy();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The desk and the app are both always mounted (see shell.tsx); this
  // watches the router for the moment navigation crosses the desk/app
  // boundary and plays the camera-flight animation to match.
  useEffect(() => {
    const prev = prevViewRef.current;
    const next = route.view;
    prevViewRef.current = next;
    const engine = engineRef.current;
    if (!engine || prev === next) return;
    if (prev === 'desk' && next !== 'desk') {
      engine.enter(VIEW_TO_DESK_KEY[next] ?? 'board');
    } else if (prev !== 'desk' && next === 'desk') {
      engine.leave();
    }
  }, [route.view]);

  return (
    <div id="home" ref={rootRef} data-o={state.settings.deskTheme}>
      <header className="bar">
        <strong>VALEX</strong>
        <div className="acts">
          <button>Live board</button>
          <button>One task</button>
          <button>How it works</button>
          <button>GitHub sync</button>
          <button className="li">Log in</button>
          <button className="yb try" onClick={() => navigate('/app/board')}>
            <span>Try demo</span>
          </button>
        </div>
      </header>
      <section className="hero">
        <div id="scene">
          <div id="cam">
            <div id="stage">
              <div id="surf" />
              <div id="flood">
                <i />
              </div>
              <div id="wordw">
                <div id="word" aria-hidden="true" />
              </div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img id="lap" src="/valex/a/laptop2.webp" alt="" />
              <div className="spill" />
              <div id="spl" aria-hidden="true" />
              <div id="shade">
                <i />
              </div>
              <div id="glass">
                <div id="screen" />
              </div>
              <svg id="rings" viewBox="0 0 400 400" aria-hidden="true">
                <circle cx="200" cy="200" r="70" />
                <circle cx="200" cy="200" r="70" />
                <circle cx="200" cy="200" r="70" />
              </svg>
              <div id="steam">
                <i />
                <i />
                <i />
              </div>
              {DESK_OBJECTS.map((o) => (
                <button
                  key={o.id}
                  className="obj"
                  data-id={o.id}
                  aria-label={`${o.name}. ${o.line}`}
                  style={
                    {
                      ...Object.fromEntries(Object.entries(o.pos).map(([k, v]) => [k, `${v}%`])),
                      '--r': `${o.rot}deg`,
                      '--d': `${o.i * 0.4}s`,
                    } as React.CSSProperties
                  }
                  onPointerEnter={(e) => e.pointerType === 'mouse' && engineRef.current?.on(o)}
                  onPointerLeave={(e) => e.pointerType === 'mouse' && engineRef.current?.on(null)}
                  onFocus={(e) => e.currentTarget.matches(':focus-visible') && engineRef.current?.on(o)}
                  onBlur={() => engineRef.current?.on(null)}
                  onClick={() => {
                    const isTouch = matchMedia('(hover:none)').matches;
                    if (isTouch) engineRef.current?.on(o);
                    else navigate(`/app/${o.id === 'stats' ? 'analytics' : o.id}`);
                  }}
                >
                  <span>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/valex/a/s-${o.id}.webp`} alt="" />
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
        <div id="row">
          {DESK_OBJECTS.map((o) => (
            <button
              key={o.id}
              data-id={o.id}
              aria-label={o.name}
              onClick={() => navigate(`/app/${o.id === 'stats' ? 'analytics' : o.id}`)}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/valex/a/s-${o.id}.webp`} alt="" />
            </button>
          ))}
        </div>
        <div id="cap" aria-live="polite" />
        <div id="pw" aria-hidden="true" />
        <div id="opt" role="group" aria-label="Desk look">
          {(['A', 'B', 'C'] as DeskOpt[]).map((o) => (
            <button
              key={o}
              aria-pressed={state.settings.deskTheme === o}
              onClick={() => {
                store.setDeskTheme(o);
                engineRef.current?.setOpt(o);
              }}
            >
              {o}
            </button>
          ))}
        </div>
      </section>
      <section id="s1" />
      <section id="s2" />
      <section id="s3" />
      <section id="s5" />
      <section id="s4" />
    </div>
  );
}
