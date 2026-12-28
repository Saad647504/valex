import { TS, dupShellHtml, taskCardHtml, ST, papHtml, s3ListHtml } from './landdata';
import { DESK_OBJECTS } from './deskdata';

const phone = () => matchMedia('(max-width:860px) and (orientation:portrait)').matches;

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Geo {
  V: number;
  b: number;
  p: boolean;
  flat: boolean;
  t1: number;
  s1: number;
  s2: number;
  s3: number;
  h2: number;
  a1: number;
  a2: number;
  a3: number;
  in2: number;
  in3: number;
  len2: number;
  pinH: number;
  card: Rect;
  stk: Rect;
  pad: Rect;
  vr: Rect | null;
}

export interface LandJourneyHandlers {
  reducedMotion: () => boolean;
  meInitials: () => string;
}

export interface LandJourney {
  destroy(): void;
}

function faceSpan(who: 'You' | 'Maya', meInitials: string): string {
  return `<span class="av" style="background:${who === 'You' ? '#c9b2e6' : '#b5cfa0'}">${who === 'You' ? meInitials : 'MC'}</span>`;
}

/**
 * Plain-TS port of design-kit/preview/land.js - the two synced "live boards"
 * in #s1, the task walkthrough in #s2, the server-steps reveal in #s3, and
 * the master scroll choreography (measure/land/fly/trip) that flies one note
 * from the desk, through the board, to the server diagram as the page
 * scrolls. Scoped to `root` (#home), same element the desk engine owns.
 */
export function createLandJourney(root: HTMLElement, handlers: LandJourneyHandlers): LandJourney {
  const home = root;
  const stage = root.querySelector('#stage') as HTMLElement;
  const hero = root.querySelector('.hero') as HTMLElement;
  const S1 = root.querySelector('#s1') as HTMLElement;
  const S2 = root.querySelector('#s2') as HTMLElement;
  const S3 = root.querySelector('#s3') as HTMLElement;
  const PIN = root.querySelector('.pin') as HTMLElement;
  const stk = root.querySelector('.stk') as HTMLElement;
  const mini3 = root.querySelector('#mini') as HTMLElement;
  const bar = root.querySelector('.bar') as HTMLElement;
  const [D0, D1, D2] = Array.from(root.querySelectorAll<HTMLElement>('.dm'));

  const still = () => handlers.reducedMotion() || matchMedia('(prefers-reduced-motion:reduce)').matches;

  const cleanups: (() => void)[] = [];
  function listen<T extends Event>(el: EventTarget, type: string, fn: (e: T) => void, opts?: AddEventListenerOptions) {
    el.addEventListener(type, fn as EventListener, opts);
    cleanups.push(() => el.removeEventListener(type, fn as EventListener, opts));
  }

  // ---------- #s1: two synced live boards ----------
  const dups = Array.from(root.querySelectorAll<HTMLElement>('.dup'));
  const VIEW: number[][] = [[], []];

  function tally(u: number) {
    dups[u].querySelectorAll('.c').forEach((c, i) => {
      (c.querySelector('h3 span') as HTMLElement).textContent = String(VIEW[u].filter((x) => x === i).length);
    });
  }
  function sync(v: number, isOn: boolean) {
    const targets = [dups[v].querySelector('.sy'), root.querySelector('#s1 footer .sy')].filter(Boolean) as HTMLElement[];
    targets.forEach((e) => {
      e.textContent = isOn ? 'Connected' : 'Sending';
      e.classList.toggle('w', !isOn);
    });
  }
  function deal() {
    dups.forEach((d, u) => {
      VIEW[u] = TS.map((k) => k.c);
      d.innerHTML = dupShellHtml(u ? 'Maya' : 'You', d.dataset.u || '', handlers.meInitials());
      TS.forEach((k) => {
        const e = document.createElement('button');
        e.className = 'd' + (k.y ? ' y' : '');
        e.innerHTML = taskCardHtml(k, handlers.meInitials());
        e.dataset.i = String(k.i);
        e.ariaLabel = `${k.t}. Press to move it to the next column`;
        d.querySelector(`[data-c="${k.c}"]`)!.append(e);
      });
      tally(u);
    });
  }
  function shift(u: number, i: number, c: number): HTMLElement {
    const d = dups[u];
    const es = Array.from(d.querySelectorAll<HTMLElement>('.d'));
    const a = new Map(es.map((e) => [e, e.getBoundingClientRect()]));
    const e = es.find((x) => x.dataset.i === String(i))!;
    const col = d.querySelector(`[data-c="${c}"]`)!;
    col.insertBefore(e, col.children[1] || null);
    VIEW[u][i] = c;
    tally(u);
    if (u === 0 && i === 0) measure();
    es.forEach((x) => {
      const o = a.get(x)!;
      const r = x.getBoundingClientRect();
      const X = o.left - r.left;
      const Y = o.top - r.top;
      if (X || Y) {
        x.animate(
          [
            { transform: `translate(${X}px,${Y}px)${x === e ? ' rotate(-3deg)' : ''}`, zIndex: x === e ? 5 : 1 },
            { transform: 'none', zIndex: x === e ? 5 : 1 },
          ],
          { duration: x === e ? 560 : 340, easing: 'cubic-bezier(.3,.8,.2,1)' }
        );
      }
    });
    return e;
  }
  let sendTimer: ReturnType<typeof setTimeout> | undefined;
  function send(u: number, i: number, c: number) {
    const v = 1 - u;
    sync(v, false);
    sendTimer = setTimeout(() => {
      const e = shift(v, i, c);
      const w: 'You' | 'Maya' = u ? 'Maya' : 'You';
      sync(v, true);
      e.classList.add('new');
      e.querySelector('em')!.innerHTML = `${faceSpan(w, handlers.meInitials())}Moved by ${w}`;
    }, 300);
  }

  const duo = root.querySelector('.duo') as HTMLElement;
  interface Drag {
    c: HTMLElement;
    u: number;
    x: number;
    y: number;
    r: DOMRect;
    touch: boolean;
    f?: HTMLElement;
    k?: Element | null;
  }
  let D: Drag | null = null;
  let lastDrag = 0;

  listen<PointerEvent>(duo, 'pointerdown', (e) => {
    const c = (e.target as HTMLElement).closest('.d') as HTMLElement | null;
    if (!c || e.button) return;
    D = {
      c,
      u: dups.indexOf(c.closest('.dup') as HTMLElement),
      x: e.clientX,
      y: e.clientY,
      r: c.getBoundingClientRect(),
      touch: e.pointerType === 'touch',
    };
    if (!D.touch) e.preventDefault();
  });
  listen<PointerEvent>(window, 'pointermove', (e) => {
    if (!D || D.touch) return;
    const x = e.clientX - D.x;
    const y = e.clientY - D.y;
    if (!D.f) {
      if (Math.hypot(x, y) < 6) return;
      D.f = D.c.cloneNode(true) as HTMLElement;
      // Not 'fl' - that's also the Filter button's class (display:flex,
      // height:44px, funnel icon via :before), and a plain class selector
      // cascades onto anything sharing the name regardless of its other
      // classes, so the dragged card used to inherit the Filter button's
      // layout and fall apart mid-drag.
      D.f.classList.add('dragging');
      Object.assign(D.f.style, { width: D.r.width + 'px', left: D.r.left + 'px', top: D.r.top + 'px' });
      home.append(D.f);
      D.c.classList.add('ghost');
    }
    D.f.style.transform = `translate(${x}px,${y}px) rotate(-3deg)`;
    const k = document.elementFromPoint(e.clientX, e.clientY)?.closest('.c');
    D.k = k && dups[D.u].contains(k) ? k : null;
    root.querySelectorAll('.c').forEach((q) => q.classList.toggle('ov', q === D!.k));
  });
  listen<PointerEvent>(window, 'pointerup', () => {
    if (!D) return;
    const q = D;
    D = null;
    root.querySelectorAll('.c').forEach((qq) => qq.classList.remove('ov'));
    if (!q.f) return;
    lastDrag = performance.now();
    q.c.classList.remove('ghost');
    const i = +q.c.dataset.i!;
    const to = q.k ? +(q.k as HTMLElement).dataset.c! : VIEW[q.u][i];
    const same = to === VIEW[q.u][i];
    const from = q.f.getBoundingClientRect();
    if (!same) shift(q.u, i, to);
    q.c.getAnimations().forEach((a) => a.cancel());
    const r = q.c.getBoundingClientRect();
    q.c.animate(
      [{ transform: `translate(${from.left - r.left}px,${from.top - r.top}px) rotate(-3deg)` }, { transform: 'none' }],
      { duration: 240, easing: 'cubic-bezier(.2,.9,.25,1)' }
    );
    q.f.remove();
    if (!same) send(q.u, i, to);
  });
  listen<PointerEvent>(window, 'pointercancel', () => {
    D?.f?.remove();
    D?.c.classList.remove('ghost');
    D = null;
  });
  listen<MouseEvent>(duo, 'click', (e) => {
    const c = (e.target as HTMLElement).closest('.d') as HTMLElement | null;
    if (!c || performance.now() - lastDrag < 300) return;
    const u = dups.indexOf(c.closest('.dup') as HTMLElement);
    const i = +c.dataset.i!;
    const to = (VIEW[u][i] + 1) % 3;
    shift(u, i, to);
    send(u, i, to);
  });

  deal();
  const rsBtn = root.querySelector('#rs');
  if (rsBtn) {
    listen(rsBtn, 'click', () => {
      deal();
      sync(0, true);
      sync(1, true);
      measure();
      trip();
    });
  }

  // ---------- #s2: inside one task ----------
  const s2ol = root.querySelector('#s2 ol')!;
  s2ol.innerHTML = ST.map(([h, p], i) => `<li><button><i>0${i + 1}</i>${h}</button><p>${p}</p></li>`).join('');
  const pap = root.querySelector('.pap')!;
  pap.innerHTML = papHtml();
  pap.querySelectorAll('.ck').forEach((b) => listen(b, 'click', () => b.firstElementChild!.classList.toggle('y')));

  let sg = -1;
  function stageOf(i: number) {
    if (i === sg) return;
    sg = i;
    S2.dataset.g = String(i);
    root.querySelectorAll('#s2 li').forEach((l, j) => l.classList.toggle('on', j === i));
    root.querySelectorAll('.pap [data-k]').forEach((e) => e.classList.toggle('hl', +(e as HTMLElement).dataset.k! === i));
  }
  stageOf(0);
  root.querySelectorAll('#s2 li button').forEach((b, i) =>
    listen(b, 'click', () => {
      if (phone()) return stageOf(i);
      if (!geo) return;
      home.scrollTo({ top: geo.a2 + (geo.len2 * (i + 0.5)) / 4, behavior: still() ? 'auto' : 'smooth' });
    })
  );

  let run = true;
  const tmButton = root.querySelector('.tm button') as HTMLElement | null;
  if (tmButton) {
    listen(tmButton, 'click', () => {
      run = !run;
      tmButton.ariaLabel = run ? 'Pause' : 'Resume';
      tmButton.style.opacity = run ? '1' : '.45';
    });
  }
  const tmTick = setInterval(() => {
    const t = root.querySelector('.tm time');
    if (run && sg === 2 && !home.hidden && t) {
      const [m, s] = t.textContent!.split(':').map(Number);
      const n = m * 60 + s + 1;
      t.textContent = Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0');
    }
  }, 1000);

  // ---------- #s3: behind the move ----------
  const s3ol = root.querySelector('#s3 ol')!;
  s3ol.innerHTML = s3ListHtml();
  let ran = false;
  let tms: ReturnType<typeof setTimeout>[] = [];
  function run3() {
    tms.forEach(clearTimeout);
    if (still()) {
      S3.dataset.r = '4';
      return;
    }
    S3.dataset.r = '0';
    tms = [1, 2, 3, 4].map((n) => setTimeout(() => (S3.dataset.r = String(n)), n * 480));
  }
  S3.dataset.r = still() ? '4' : '0';
  const againBtn = root.querySelector('#again');
  if (againBtn) listen(againBtn, 'click', run3);

  // ---------- one note, three trips ----------
  const OUT: Record<string, [number, number, number]> = {
    focus: [-1, -1, 900],
    ai: [1, -1, 650],
    board: [-1, 0, 650],
    stats: [1, 0, 900],
  };
  let geo: Geo | null = null;
  let sp = 0;
  let loop = 0;
  let last: number[] = [];
  const BAR = () => bar.offsetHeight;
  const off = (e: HTMLElement, rootEl: HTMLElement): Rect => {
    let x = 0;
    let y = 0;
    const w = e.offsetWidth;
    const h = e.offsetHeight;
    for (let n: HTMLElement | null = e; n && n !== rootEl; n = n.offsetParent as HTMLElement | null) {
      x += n.offsetLeft;
      y += n.offsetTop;
    }
    return { x: x + w / 2, y: y + h / 2, w, h };
  };

  function measure(): Geo | null {
    if (home.hidden) return geo;
    const V = innerHeight;
    const b = BAR();
    const h = hero.offsetHeight;
    const h1 = S1.offsetHeight;
    const h2 = S2.offsetHeight;
    const p = !!phone();
    const flat = getComputedStyle(PIN).position === 'static';
    const t1 = Math.min(b, V - h1);
    S1.style.top = t1 + 'px';
    const s1 = b + h;
    const s2 = s1 + h1;
    const s3 = s2 + h2 - (flat ? 0 : V);
    const card = dups[0].querySelector('.d.y') as HTMLElement;
    const hr = hero.getBoundingClientRect();
    const pr = (
      p ? root.querySelector('#row [data-id=notes] img') : stage.querySelector('[data-id=notes] img')
    )!.getBoundingClientRect();
    const vr = Array.from(root.querySelectorAll<HTMLElement>('.vr')).find((e) => e.offsetWidth);
    geo = {
      V,
      b,
      p,
      flat,
      t1,
      s1,
      s2,
      s3,
      h2,
      a1: s1 - b,
      a2: s2 - b,
      a3: s3 - b,
      in2: s2 - V,
      in3: s3 - V,
      len2: Math.max(1, h2 - (flat ? V * 0.2 : V * 2) + b),
      pinH: PIN.offsetHeight,
      card: off(card, S1),
      stk: off(stk, flat ? S2 : PIN),
      pad: { x: pr.left + pr.width / 2, y: pr.top - hr.top + b + pr.height / 2, w: pr.width * 0.78, h: pr.height * 0.78 },
      vr: vr && vr.offsetHeight ? off(vr, S3) : null,
    };
    if (geo.vr) {
      Object.assign(mini3.style, {
        left: geo.vr.x - geo.vr.w / 2 + 'px',
        top: geo.vr.y - geo.vr.h / 2 + 'px',
        width: geo.vr.w + 'px',
        height: geo.vr.h + 'px',
      });
    }
    last = [];
    face();
    return geo;
  }

  function face() {
    const c = dups[0].querySelector('.d.y') as HTMLElement;
    const f = stk.querySelector('.face') as HTMLElement;
    const k = c.cloneNode(true) as HTMLElement;
    k.removeAttribute('style');
    k.style.cssText = `width:${c.offsetWidth}px;height:${c.offsetHeight}px;margin:0`;
    k.querySelector('.face')?.remove();
    k.tabIndex = -1;
    f.replaceChildren(k);
    f.style.transform = `scale(${stk.offsetWidth / c.offsetWidth},${stk.offsetHeight / c.offsetHeight})`;
  }

  const clamp = (x: number) => Math.max(0, Math.min(1, x));
  const ease = (p: number) => p * p * p * (p * (6 * p - 15) + 10);
  const turn = (p: number, a: number, b: number): [number, boolean] => {
    const t = clamp((p - a) / (b - a));
    return [Math.abs(Math.cos(t * Math.PI)), t < 0.5];
  };
  function fly(e: HTMLElement, A: Rect, B: Rect, p: number, r0: number, r1: number, sway: number, fl = 1) {
    const q = ease(p);
    const k = Math.sin(p * Math.PI);
    e.style.transform = `translate3d(${(A.x - B.x) * (1 - q) + k * sway}px,${(A.y - B.y) * (1 - q)}px,0) rotate(${
      r0 + (r1 - r0) * q + k * (sway > 0 ? 7 : -7)
    }deg) scale(${(A.w / B.w + (1 - A.w / B.w) * q) * fl * (1 + k * 0.05)},${(A.h / B.h + (1 - A.h / B.h) * q) * (1 + k * 0.05)})`;
  }
  const at = (o: Rect, y: number): Rect => ({ x: o.x, y: o.y + y, w: o.w, h: o.h });
  const vis = (e: HTMLElement, y: boolean) => {
    const v = y ? '' : 'hidden';
    if (e.style.visibility !== v) e.style.visibility = v;
  };

  let landM = false;
  let landD = false;

  function land() {
    loop = 0;
    if (home.hidden) return;
    const G = geo || measure();
    if (!G) return;
    const s = home.scrollTop;
    sp += (s - sp) * (still() ? 1 : 0.22);
    if (Math.abs(s - sp) < 0.4) sp = s;

    const p0 = clamp(sp / (G.a1 * 0.94));
    const p1 = clamp((sp - G.in2 - G.V * 0.04) / (G.V * 0.9 - G.b));
    const p2 = clamp((sp - G.in3 - G.V * 0.05) / (G.V * 0.9 - G.b));
    const y1 = Math.max(G.t1, G.s1 - s);
    const y2 = G.flat ? G.s2 - s : Math.min(Math.max(G.b, G.s2 - s), G.s2 + G.h2 - G.pinH - s);
    const y3 = G.s3 - s;

    vis(hero, s < G.a1 + 2);
    vis(S1, s < G.a2 + 2);
    vis(S2, s < G.a3 + (G.flat ? G.V : 2));

    if (!still()) {
      const c = dups[0].querySelector('.d.y') as HTMLElement;
      if (p0 !== last[0]) {
        const q = ease(clamp(p0 / 0.85));
        const op = 1 - clamp((p0 - 0.25) / 0.45);
        D0.style.opacity = String(clamp((p0 - 0.12) * 1.15) * 0.72);
        if (!G.p) {
          DESK_OBJECTS.forEach((o) => {
            if (!OUT[o.id]) return;
            const e = stage.querySelector(`.obj[data-id=${o.id}]`) as HTMLElement | null;
            if (!e) return;
            const [x, y, d] = OUT[o.id];
            e.style.translate = q ? `${x * d * q}px ${y * d * q}px` : '';
            e.style.opacity = String(op);
          });
        }
        const capEl = root.querySelector('#cap') as HTMLElement;
        capEl.style.opacity = String(1 - clamp(p0 * 3));
      }
      if (p0 > 0 && p0 < 1) {
        const [w, n] = turn(p0, 0.4, 0.72);
        fly(c, G.pad, at(G.card, y1), p0, -6, 0, G.p ? -10 : 30, w);
        c.style.opacity = String(clamp(p0 * 30));
        c.style.zIndex = '6';
        c.style.pointerEvents = 'none';
        (c.querySelector('.face') as HTMLElement).style.opacity = n ? '1' : '0';
      } else if (p0 !== last[0]) {
        c.style.transform = c.style.zIndex = c.style.pointerEvents = '';
        c.style.opacity = p0 ? '' : '0';
        (c.querySelector('.face') as HTMLElement).style.opacity = '0';
      }
      if (p1 !== last[1] || (p1 > 0 && p1 < 1)) {
        D1.style.opacity = String(clamp(p1 * 0.8) * 0.72);
        const f = stk.querySelector('.face') as HTMLElement;
        const im = stk.querySelector('img') as HTMLElement;
        if (p1 < 1) {
          const [w, n] = turn(p1, 0.12, 0.46);
          fly(stk, at(G.card, y1), at(G.stk, y2), p1, 0, -9.1, G.p ? -8 : -46, w);
          stk.style.transition = 'none';
          stk.style.opacity = p1 > 0 ? '1' : '0';
          f.style.opacity = n ? '1' : '0';
          im.style.opacity = n ? '0' : '1';
        } else {
          stk.style.transform = stk.style.transition = stk.style.opacity = im.style.opacity = '';
          f.style.opacity = '0';
        }
      }
      if (p2 !== last[2] || (p2 > 0 && p2 < 1)) {
        D2.style.opacity = String(clamp(p2 * 0.75) * 0.75);
        // The note itself leaves the page. Without this, one copy stayed behind while another flew off.
        stk.style.visibility = p2 > 0 && G.vr ? 'hidden' : '';
        if (p2 > 0 && p2 < 1 && G.vr) {
          fly(mini3, at(G.stk, y2), at(G.vr, y3), p2, -9.1, 16, G.p ? 10 : 40);
          mini3.style.opacity = String(Math.min(clamp(p2 * 30), 1 - clamp((p2 - 0.9) / 0.1)));
        } else {
          mini3.style.opacity = '0';
        }
      }
      last = [p0, p1, p2];
    }
    if (G.p) {
      const top = G.stk.y - G.stk.h / 2 + y2;
      stageOf(Math.max(0, Math.min(3, Math.floor(((G.V * 0.7 - top) / (G.V * 0.62)) * 4))));
    } else if (!G.flat) {
      stageOf(Math.max(0, Math.min(3, Math.floor(((s - G.a2) / G.len2) * 4))));
    }
    if (!ran && p2 > 0.93) {
      ran = true;
      run3();
    }
    if (p2 <= 0.05 && ran) {
      ran = false;
      S3.dataset.r = '0';
    }

    const mv = s > 6;
    if (mv !== landM) {
      landM = mv;
      home.classList.toggle('moved', mv);
    }
    const d = s > G.a1 - G.b * 0.5;
    if (d !== landD) {
      landD = d;
      home.classList.toggle('deep', d);
    }
    if (sp !== s) loop = requestAnimationFrame(land);
  }

  function trip() {
    if (!loop) loop = requestAnimationFrame(land);
  }
  let mt = 0;
  const again = () => {
    cancelAnimationFrame(mt);
    mt = requestAnimationFrame(() => {
      measure();
      trip();
    });
  };
  listen(home, 'scroll', trip, { passive: true });
  // A lazy picture has no height until it arrives, and a flight measured before that has nowhere to land.
  root.addEventListener('load', again, true);
  cleanups.push(() => root.removeEventListener('load', again, true));
  const ros = [home, S1, S2].map((e) => {
    const ro = new ResizeObserver(again);
    ro.observe(e);
    return ro;
  });
  document.fonts?.ready.then(again);
  measure();
  trip();

  const io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && e.target.classList.add('in')), {
    root: home,
    threshold: 0.12,
  });
  const s4 = root.querySelector('#s4');
  if (s4) io.observe(s4);

  const goTo: Record<string, () => number> = {
    s1: () => geo?.a1 ?? 0,
    s2: () => (geo?.a2 ?? 0) + 4,
    s3: () => geo?.a3 ?? 0,
    s5: () => (root.querySelector('#s5') as HTMLElement).getBoundingClientRect().top + home.scrollTop - (geo?.b ?? 0) + 1,
  };
  root.querySelectorAll<HTMLElement>('[data-to]').forEach((b) =>
    listen(b, 'click', () => {
      measure();
      const to = goTo[b.dataset.to!];
      if (to) home.scrollTo({ top: to(), behavior: still() ? 'auto' : 'smooth' });
    })
  );

  // ---------- #s5: type a commit, push it, watch the card go ----------
  const S5 = root.querySelector('#s5');
  if (S5) {
    const f = S5.querySelector('form') as HTMLFormElement;
    const i = f.querySelector('input') as HTMLInputElement;
    const cols = Array.from(S5.querySelectorAll<HTMLElement>('.c'));
    const card = S5.querySelector('.d.y') as HTMLElement;
    const out = S5.querySelector('.res') as HTMLElement;
    const MSG = ['FT-14 menu fits', 'fixes FT-14, menu fits'];
    const [linkBtn, finishBtn, rstBtn] = Array.from(S5.querySelectorAll<HTMLButtonElement>('.pickm button'));
    const KEY = /\b(?:(close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+)?([A-Z]{2,5})-(\d+)\b/gi;
    const refs = (msg: string) => Array.from(msg.matchAll(KEY)).map((m) => ({ done: !!m[1], key: m[2].toUpperCase(), id: Number(m[3]) }));
    const sha = () => Array.from({ length: 7 }, () => '0123456789abcdef'[(Math.random() * 16) | 0]).join('');
    const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] as string));

    const tell = () => {
      const r = refs(i.value).find((r) => r.key === 'FT' && r.id === 14);
      out.textContent = r ? (r.done ? '\u201cfixes\u201d moves the task to Done.' : 'The key links the commit to the task.') : 'Mention FT-14 and Valex knows where it goes.';
      if (linkBtn) linkBtn.setAttribute('aria-pressed', String(i.value === MSG[0]));
      if (finishBtn) finishBtn.setAttribute('aria-pressed', String(i.value === MSG[1]));
    };
    const count = () => cols.forEach((x) => { const span = x.querySelector('h3 span'); if (span) span.textContent = String(x.querySelectorAll('.d').length); });
    const move = (to: HTMLElement) => {
      if (card.parentElement === to) return;
      const a = card.getBoundingClientRect();
      to.querySelector('h3')!.after(card);
      const b = card.getBoundingClientRect();
      count();
      if (!still()) {
        card.animate(
          [
            { transform: `translate(${a.left - b.left}px,${a.top - b.top}px)` },
            { transform: `translate(${(a.left - b.left) * 0.5}px,${(a.top - b.top) * 0.5 - 46}px) rotate(3deg) scale(1.05)`, offset: 0.5 },
            { transform: 'none' },
          ],
          { duration: 720, easing: 'cubic-bezier(.5,0,.15,1)' }
        );
      }
    };

    i.value = MSG[1];
    tell();
    count();
    listen(i, 'input', tell);
    if (linkBtn) listen(linkBtn, 'click', () => { i.value = MSG[0]; tell(); });
    if (finishBtn) listen(finishBtn, 'click', () => { i.value = MSG[1]; tell(); });
    listen(f, 'submit', (e) => {
      e.preventDefault();
      const r = refs(i.value).find((r) => r.key === 'FT' && r.id === 14);
      if (!r) {
        out.textContent = 'Pushed, but no task was mentioned, so nothing moved.';
        return;
      }
      const stub = card.querySelector('.stub') as HTMLElement;
      stub.innerHTML = `<svg class="git" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM2 12h6.500M15.500 12H22"/></svg><code>${sha()}</code><span>${esc(i.value)}</span>`;
      stub.hidden = false;
      if (!still()) stub.animate([{ opacity: 0, transform: 'translateY(-8px)' }, { opacity: 1, transform: 'none' }], { duration: 380 });
      card.classList.toggle('fin', r.done);
      if (r.done) {
        move(cols[1]);
        out.textContent = 'Done. Nobody had to touch the board.';
      } else {
        move(cols[0]);
        out.textContent = 'The commit is on the task now.';
      }
    });
    if (rstBtn) {
      listen(rstBtn, 'click', () => {
        (card.querySelector('.stub') as HTMLElement).hidden = true;
        card.classList.remove('fin');
        move(cols[0]);
        i.value = MSG[1];
        tell();
      });
    }
  }

  return {
    destroy() {
      cleanups.forEach((fn) => fn());
      clearTimeout(sendTimer);
      clearInterval(tmTick);
      tms.forEach(clearTimeout);
      cancelAnimationFrame(loop);
      cancelAnimationFrame(mt);
      ros.forEach((ro) => ro.disconnect());
      io.disconnect();
    },
  };
}
