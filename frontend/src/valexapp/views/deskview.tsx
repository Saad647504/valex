'use client';

import { useEffect, useRef, useState } from 'react';
import { useDemoState, useDemoStore } from '@/data';
import { useAppRouter } from '../router/useapprouter';
import type { ViewId } from '../router/routes';
import { createDeskEngine, type DeskEngine } from '../desk/deskengine';
import { createLandJourney, type LandJourney } from '../desk/landjourney';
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
  const journeyRef = useRef<LandJourney | null>(null);
  const prevViewRef = useRef<ViewId>(route.view);
  // Frozen at the first render (server and client agree, since both start
  // from the same initial route) so the desk is hidden from the very first
  // byte of HTML when a direct link opens straight into the app - the
  // engine effect below still owns this attribute for every animated
  // change after that, React never writes it again.
  const [deskHiddenAtStart] = useState(() => route.view !== 'desk');

  useEffect(() => {
    if (route.view === 'desk') document.title = 'Valex';
  }, [route.view]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    // #home's `hidden` attribute (already correct from the first render,
    // via deskHiddenAtStart) is owned by the engine from here on - it only
    // flips at the end of the camera-flight animation, and React must never
    // write it again, or it would hide the desk instantly instead of
    // letting the flight play.
    const engine = createDeskEngine(root, {
      getState: () => store.getSnapshot(),
      reducedMotion: () => store.getSnapshot().settings.reducedMotion,
    });
    engineRef.current = engine;
    engine.setOpt(state.settings.deskTheme);
    const journey = createLandJourney(root, {
      reducedMotion: () => store.getSnapshot().settings.reducedMotion,
      meInitials: () => store.getSnapshot().me.initials,
    });
    journeyRef.current = journey;
    return () => {
      journey.destroy();
      journeyRef.current = null;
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
      store.setSignedIn(true);
    } else if (prev !== 'desk' && next === 'desk') {
      engine.leave();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.view]);

  // Settings can change the desk look while the desk sits hidden behind the
  // app - keep the live engine in sync so it's already right when you fly back.
  useEffect(() => {
    engineRef.current?.setOpt(state.settings.deskTheme);
  }, [state.settings.deskTheme]);

  return (
    <div id="home" ref={rootRef} data-o={state.settings.deskTheme} hidden={deskHiddenAtStart}>
      <header className="bar">
        <strong>VALEX</strong>
        <div className="acts">
          <button data-to="s1">Live board</button>
          <button data-to="s2">One task</button>
          <button data-to="s3">How it works</button>
          <button data-to="s5">GitHub sync</button>
          <button className="li" data-login="" hidden={state.signedIn}>
            Log in
          </button>
          <button className="yb try" onClick={() => navigate('/app/board')}>
            <span>{state.signedIn ? 'Open my board' : 'Try demo'}</span>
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
        <i className="dm" />
      </section>
      <section id="s1">
        <h2>
          Move it here.
          <br />
          <em>Watch it move there.</em>
        </h2>
        <p className="mo">
          One project. Two live sessions.
          <br />
          <span className="mus">Drag the yellow task to In progress.</span>
          <span className="tch">Tap the yellow task to move it.</span>
        </p>
        <div className="duo">
          <div className="dup" data-u="You" />
          <div className="dup" data-u="Maya Chen" />
        </div>
        <footer>
          <span className="sy" role="status">
            Connected
          </span>
          <button className="lk" id="rs">
            Reset demo
          </button>
        </footer>
        <i className="dm" />
      </section>
      <section id="s2">
        <div className="pin">
          <div className="l">
            <h2>
              Inside
              <br />
              one task.
            </h2>
            <p>Follow FT-14 from the first note to the final check.</p>
            <ol />
          </div>
          <div className="r2">
            <div className="stk">
              <div className="face" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/valex/c/note.webp" alt="Handwritten note: menu clips on small phones" loading="lazy" />
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="pg" src="/valex/c/page2.webp" alt="" loading="lazy" />
            <article className="pap" />
            <div className="tm">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/valex/c/timer2.webp" alt="" loading="lazy" />
              <p>
                FT-14
                <span>Focus session</span>
              </p>
              <button aria-label="Pause">
                <i />
                <i />
              </button>
              <time>18:42</time>
              <u />
            </div>
          </div>
        </div>
        <i className="dm" />
      </section>
      <section id="s3">
        <h2>Behind the move.</h2>
        <p className="su">How a task reaches your teammate.</p>
        <a className="lk vc" href="https://github.com/Saad647504/valex" target="_blank" rel="noopener">
          View code
        </a>
        <div className="plate">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/valex/c/draw2.webp"
            alt="A task card moves from your notebook, through the server and database, to your teammate's notebook"
            loading="lazy"
          />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="pb" src="/valex/c/padblank.webp" alt="" loading="lazy" />
          <i id="vr" className="vr" />
          <svg className="a1" viewBox="0 0 100 40">
            <path d="M2 20H96M80 5l17 15-17 15" />
          </svg>
          <svg className="a2" viewBox="0 0 100 40">
            <path d="M2 20H96M80 5l17 15-17 15" />
          </svg>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img id="mini" src="/valex/c/note.webp" alt="" loading="lazy" />
        <ol />
        <button className="lk" id="again">
          Send it again
        </button>
      </section>
      <section id="s5">
        <div className="gl">
          <h2>
            Commit it.
            <br />
            The card moves.
          </h2>
          <p className="su">Connect a project to GitHub and your commits update the board.</p>
          <form onSubmit={(e) => e.preventDefault()}>
            <label htmlFor="gm">git commit -m</label>
            <input id="gm" maxLength={60} autoComplete="off" spellCheck={false} />
            <button className="yb" type="submit">
              Push
            </button>
          </form>
          <div className="pickm" role="group" aria-label="Example commits">
            <button type="button">Link it</button>
            <button type="button">Finish it</button>
            <button type="button" className="rst">
              Start over
            </button>
          </div>
          <p className="res" aria-live="polite" />
        </div>
        <div className="gb">
          <div className="c">
            <h3>
              In progress
              <span>2</span>
            </h3>
            <div className="d y">
              <small>FT-14</small>
              <b>Fix mobile navigation</b>
              <div className="stub" hidden />
            </div>
            <div className="d">
              <small>FT-16</small>
              <b>Decode live positions</b>
            </div>
          </div>
          <div className="c">
            <h3>
              Done
              <span>1</span>
            </h3>
            <div className="d">
              <small>FT-13</small>
              <b>Set up database</b>
            </div>
          </div>
        </div>
      </section>
      <section id="s4">
        <h2>Bring your team.</h2>
        <button className="bb try" onClick={() => navigate('/app/board')}>
          {state.signedIn ? 'Open my board' : 'Try the demo'}
        </button>
        <footer>
          <strong>VALEX</strong>
          <a href="https://github.com/Saad647504/valex" target="_blank" rel="noopener">
            Source code
          </a>
          <button data-login="" hidden={state.signedIn}>
            Log in
          </button>
        </footer>
      </section>
    </div>
  );
}
