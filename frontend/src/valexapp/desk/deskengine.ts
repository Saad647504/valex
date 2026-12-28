import type { DemoState } from '@/data';
import { LINE, screenHtml, type DeskObject } from './deskdata';

const phone = () => matchMedia('(max-width:860px) and (orientation:portrait)').matches;
const touch = () => phone() || matchMedia('(hover:none)').matches;

export type DeskOpt = 'A' | 'B' | 'C';

export interface DeskEngineHandlers {
  getState: () => DemoState;
  reducedMotion: () => boolean;
}

export interface DeskEngine {
  on(obj: DeskObject | null): void;
  setOpt(opt: DeskOpt): void;
  enter(key: string): void;
  leave(): void;
  destroy(): void;
}

/**
 * Plain-TS port of design-kit/preview/hero.js - the desk scene's hover
 * captions, big-word/lamp/spill looks, the laptop-screen crossfade, and the
 * camera flight into/out of the app. Scoped to `root` (#home) except for
 * #wrap, which lives in the sibling app-chrome tree and is looked up once.
 */
export function createDeskEngine(root: HTMLDocument | HTMLElement, handlers: DeskEngineHandlers): DeskEngine {
  const $ = <T extends Element = HTMLElement>(sel: string) => root.querySelector(sel) as T | null;
  const home = root as HTMLElement;
  const scene = $('#scene')!;
  const stage = $('#stage')!;
  const scr = $('#screen')!;
  const cam = $<HTMLElement>('#cam')!;
  const glass = $<HTMLElement>('#glass')!;
  const wordEl = $('#word')!;
  const pwEl = $('#pw')!;
  const flood = $<HTMLElement>('#flood')!;
  const floodInner = flood.firstElementChild as HTMLElement;
  const shadeDot = $<HTMLElement>('#shade i')!;
  const spl = $('#spl')!;
  const capEl = $('#cap')!;

  let opt: DeskOpt = 'B';
  let hov: DeskObject | null = null;
  let shown = '';
  let busy = false;
  let typTimer: ReturnType<typeof setInterval> | undefined;
  let fsec = 1122;
  let lampA = [0, 0];
  let lampTarget = [0, 0];
  let lampRaf = 0;
  let destroyed = false;
  // The latest enter()/leave() asked for while one was already running -
  // enter()/leave() themselves are a no-op while busy, so without this the
  // request is just lost and the screen stops matching the address (sign
  // out, then back in before the leave animation finishes; demo, then
  // Back before the enter animation finishes). Only ever the *last* ask
  // survives - an earlier one mid-flight is moot once a newer one lands.
  let pending: (() => void) | null = null;

  function flushPending() {
    if (!pending || destroyed) return;
    const next = pending;
    pending = null;
    next();
  }

  const still = () => handlers.reducedMotion() || matchMedia('(prefers-reduced-motion:reduce)').matches;

  function word(t: string) {
    [wordEl, pwEl].forEach((w) => {
      w.replaceChildren(
        ...Array.from(t).map((c, i) => {
          const s = document.createElement('span');
          const q = document.createElement('i');
          q.textContent = c;
          q.style.animationDelay = `${i * 0.03}s`;
          s.append(q);
          return s;
        })
      );
    });
    fitWord();
  }

  function fitWord() {
    const w = phone() ? pwEl : wordEl;
    if (opt !== 'B') return;
    w.style.fontSize = '200px';
    const f = (200 * innerWidth * (phone() ? 0.93 : 0.965)) / (w.scrollWidth || 1);
    w.style.fontSize = `${Math.min(f, phone() ? Math.min(innerWidth * 0.3, innerHeight * 0.17) : stage.clientHeight * 0.62)}px`;
  }

  function put(key: string) {
    if (key === shown) return;
    const was = shown;
    shown = key;
    clearInterval(typTimer);
    scr.querySelectorAll('.out').forEach((e) => e.remove());
    const o = scr.lastElementChild;
    scr.insertAdjacentHTML('beforeend', screenHtml(key, handlers.getState()));
    if (was && o) {
      scr.lastElementChild!.classList.add('in');
      o.classList.remove('in');
      o.classList.add('out');
      setTimeout(() => o.remove(), 500);
    }
    if (key === 'ai') {
      const q = scr.lastElementChild!.querySelector('q')!;
      const t = 'What should I do first?';
      let i = 0;
      typTimer = setInterval(() => {
        q.textContent = t.slice(0, ++i);
        if (i >= t.length) clearInterval(typTimer);
      }, 42);
    }
    if (key === 'focus') {
      const b = scr.lastElementChild!.querySelector('b')!;
      typTimer = setInterval(() => {
        fsec++;
        b.textContent = `${Math.floor(fsec / 60)}:${String(fsec % 60).padStart(2, '0')}`;
      }, 1000);
    }
  }

  function cap(o: DeskObject | null) {
    const t = touch();
    capEl.innerHTML = o
      ? `<b>${o.name}</b><p>${o.line}</p>${t ? `<button class="yb">${o.id === 'ai' ? 'Ask the AI' : 'Open ' + o.name}</button>` : ''}`
      : `<b>${LINE[opt]}</b><p>${t ? 'Tap' : 'Hover over'} anything on the desk.</p>`;
    const b = capEl.querySelector('button');
    if (b) b.addEventListener('click', () => enter(o!.id));
  }

  const SPILL: Record<string, [string, string | number][]> = {
    board: [
      ['Draw flight paths', ''],
      ['Fix mobile navigation', 'y'],
      ['Decode live positions', ''],
    ],
    notes: [
      ['Menu clips on small phones', 0],
      ['Ask Sarah about API limits', 1],
      ['Darker plane icons', 2],
      ['Order a new antenna', 3],
    ],
    ai: [
      ['What should I do first?', ''],
      ['Start with the decoder.', 'y'],
    ],
    focus: [],
    stats: [],
  };
  const NC = ['#fdd14b', '#f3b9a0', '#b5cfa0', '#c9b2e6', '#f3e7d3'];

  function mid(o: DeskObject): [number, number] {
    const p = o.pos;
    const left = p.left != null ? p.left : 100 - (p.right ?? 0) - p.width;
    return [left + p.width / 2, p.top + p.height / 2];
  }

  function spill(o: DeskObject | null) {
    spl.replaceChildren();
    if (opt !== 'C' || !o || phone()) return;
    const list = SPILL[o.id] ?? [];
    const isNote = o.id === 'notes';
    const w = isNote ? 8.1 : o.id === 'ai' ? 17 : 12.6;
    const gap = 1.5;
    const totalW = list.length * w + (list.length - 1) * gap;
    const [mx, my] = mid(o);
    list.forEach(([t, c], i) => {
      const e = document.createElement('div');
      e.className = isNote ? 'n' : `k ${c}`;
      e.textContent = String(t);
      const x = 48.85 - totalW / 2 + i * (w + gap);
      e.style.cssText = `left:${x}%;width:${w}%;--fx:${((mx - x - w / 2) * stage.offsetWidth) / 100}px;--fy:${((my - 78) * stage.offsetHeight) / 100}px;animation-delay:${i * 0.06}s`;
      if (isNote) e.style.backgroundColor = NC[c as number];
      spl.append(e);
    });
  }

  function lampStep() {
    lampRaf = 0;
    lampA = lampA.map((v, i) => v + (lampTarget[i] - v) * (still() ? 1 : 0.13));
    shadeDot.style.transform = `translate3d(${(lampA[0] * stage.offsetWidth) / 100}px,${(lampA[1] * stage.offsetHeight) / 100}px,0)`;
    if (Math.hypot(lampTarget[0] - lampA[0], lampTarget[1] - lampA[1]) > 0.1) lampRaf = requestAnimationFrame(lampStep);
  }
  function lamp(x: number, y: number) {
    lampTarget = [(x - 49) * 0.62, (y - 33) * 0.5];
    if (!lampRaf) lampRaf = requestAnimationFrame(lampStep);
  }

  function on(o: DeskObject | null) {
    if (busy) return;
    hov = o;
    home.classList.toggle('hov', !!o);
    home.dataset.h = o ? o.id : '';
    root.querySelectorAll('.obj, #row button').forEach((b) => {
      b.classList.toggle('on', !!o && (b as HTMLElement).dataset.id === o.id);
    });
    cap(o);
    put(o ? o.id : `hi${opt}`);
    spill(o);
    if (opt === 'A') lamp(...(o ? mid(o) : ([49, 33] as [number, number])));
    if (opt !== 'B') return;
    word(o ? o.name.toUpperCase() : 'VALEX');
    const c = floodInner;
    c.getAnimations().forEach((a) => a.cancel());
    if (o) {
      const b = flood.getBoundingClientRect();
      const targetSel = phone() ? `#row [data-id=${o.id}]` : `[data-id=${o.id}]`;
      const q = (phone() ? $('#row') : stage)!.querySelector(targetSel)?.getBoundingClientRect();
      if (q) {
        const x = q.left + q.width / 2 - b.left;
        const y = q.top + q.height / 2 - b.top;
        const R = Math.hypot(Math.max(x, b.width - x), Math.max(y, b.height - y));
        c.style.cssText = `left:${x - R}px;top:${y - R}px;width:${2 * R}px;height:${2 * R}px`;
      }
      flood.className = `f-${o.id}`;
      flood.style.opacity = '1';
      c.animate([{ transform: 'scale(.02)' }, { transform: 'none' }], {
        duration: still() ? 1 : 560,
        easing: 'cubic-bezier(.3,.7,.2,1)',
      });
    } else {
      flood.style.opacity = '0';
    }
  }

  function pin() {
    const w = glass.offsetWidth;
    const h = glass.offsetHeight;
    const d = [
      [0.0164, 0.0505],
      [0.9925, 0.0476],
      [0.9693, 0.9075],
      [0.0299, 0.899],
    ].map(([x, y]) => [x * w, y * h]);
    const s = [
      [0, 0],
      [960, 0],
      [960, 488],
      [0, 488],
    ];
    const M: number[][] = [];
    s.forEach(([x, y], i) => {
      const [X, Y] = d[i];
      M.push([x, y, 1, 0, 0, 0, -x * X, -y * X, X], [0, 0, 0, x, y, 1, -x * Y, -y * Y, Y]);
    });
    for (let c = 0; c < 8; c++) {
      let p = c;
      for (let r = c; r < 8; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      [M[c], M[p]] = [M[p], M[c]];
      const v = M[c][c];
      M[c] = M[c].map((q) => q / v);
      for (let r = 0; r < 8; r++)
        if (r !== c) {
          const f = M[r][c];
          M[r] = M[r].map((q, j) => q - f * M[c][j]);
        }
    }
    const [a, b, c, D, e, f, G, H] = M.map((r) => r[8]);
    scr.style.transform = `matrix3d(${a},${D},0,${G},${b},${e},0,${H},0,0,1,0,${c},${f},0,1)`;
    fitWord();
    lampStep();
  }

  function set(o: DeskOpt) {
    opt = o;
    home.dataset.o = o;
    flood.style.opacity = '0';
    shown = '';
    scr.replaceChildren();
    word('VALEX');
    on(null);
  }

  function lens() {
    const c = cam.getBoundingClientRect();
    const g = glass.getBoundingClientRect();
    const gx = g.left + g.width * 0.5;
    const gy = g.top + g.height * 0.478;
    const s = Math.max(innerWidth / (g.width * 0.94), innerHeight / (g.height * 0.84));
    cam.style.transformOrigin = `${gx - c.left}px ${gy - c.top}px`;
    return `translate(${innerWidth / 2 - gx}px,${innerHeight / 2 - gy}px) scale(${s})`;
  }

  function enter(key: string) {
    if (busy) {
      pending = () => enter(key);
      return;
    }
    busy = true;
    put(screenHtml(key, handlers.getState()) ? key : 'board');
    const w = document.getElementById('wrap');
    const far = home.scrollTop > 80;
    const d = still() ? 1 : far ? 450 : 900;
    if (w) {
      w.classList.add('show');
      w.animate(
        far ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0 }, { opacity: 0, offset: 0.58 }, { opacity: 1 }],
        { duration: d, fill: 'both' }
      ).onfinish = () => {
        home.hidden = true;
        w.removeAttribute('inert');
        w.getAnimations().forEach((a) => a.cancel());
        busy = false;
        flushPending();
      };
    } else {
      busy = false;
      flushPending();
    }
    if (far) return;
    home.classList.add('fly');
    cam.animate([{ transform: 'none' }, { transform: lens() }], {
      duration: d,
      easing: 'cubic-bezier(.6,0,.2,1)',
      fill: 'forwards',
    });
  }

  function leave() {
    if (busy) {
      pending = () => leave();
      return;
    }
    if (home.hidden === false) return;
    busy = true;
    home.hidden = false;
    home.scrollTop = 0;
    const w = document.getElementById('wrap');
    const d = still() ? 1 : 800;
    if (w) w.setAttribute('inert', '');
    scr.replaceChildren();
    shown = '';
    put('board');
    cam.getAnimations().forEach((a) => a.cancel());
    pin();
    const z = lens();
    w?.animate([{ opacity: 1 }, { opacity: 0, offset: 0.35 }, { opacity: 0 }], { duration: d, fill: 'both' });
    home.classList.remove('fly');
    cam.animate([{ transform: z }, { transform: 'none' }], { duration: d, easing: 'cubic-bezier(.5,0,.15,1)' }).onfinish = () => {
      w?.classList.remove('show');
      w?.getAnimations().forEach((a) => a.cancel());
      busy = false;
      on(null);
      flushPending();
    };
  }

  const ro = new ResizeObserver(() => {
    if (!busy && !home.hidden) {
      pin();
      cap(hov);
    }
  });
  ro.observe(glass);
  pin();
  document.fonts?.ready.then(() => !destroyed && fitWord());

  function onScenePointerDown(e: PointerEvent) {
    if (touch() && hov && !(e.target as HTMLElement).closest('.obj,button')) on(null);
  }
  scene.addEventListener('pointerdown', onScenePointerDown);

  return {
    on,
    setOpt: set,
    enter,
    leave,
    destroy() {
      destroyed = true;
      pending = null;
      ro.disconnect();
      clearInterval(typTimer);
      if (lampRaf) cancelAnimationFrame(lampRaf);
      scene.removeEventListener('pointerdown', onScenePointerDown);
    },
  };
}
