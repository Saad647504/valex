/**
 * The board's pointer drag-and-drop, ported from design-kit/preview/index.html's
 * inline script (the `g`/lift/pointermove/drop functions) with the same numbers
 * (6px move threshold, 260ms touch hold, tilt clamp +-9deg lerped at .3, 230ms
 * drop flight, cubic-bezier(.2,.9,.25,1) everywhere).
 *
 * Unlike the preview, this never detaches a React-owned card node from its
 * parent: the real card is hidden in place (display:none, so it reserves no
 * space) and a cloned node does the flying while a plain "gap" placeholder
 * marks the drop target. Only the final column/position is ever handed back
 * to React, through the handlers below, once the gesture ends.
 */

export interface BoardDragHandlers {
  onOpenTask(taskId: number): void;
  onToggleDone(taskId: number): void;
  onToggleChecklistRow(taskId: number, index: number): void;
  onArrowMove(taskId: number, toColumn: number): void;
  beforeReorder(): void;
  onDrop(taskId: number, toColumn: number, beforeTaskId: number | null): void;
}

interface DragSession {
  card: HTMLElement;
  taskId: number;
  fromColumn: number;
  rect: DOMRect;
  dx: number;
  dy: number;
  startX: number;
  startY: number;
  prevX: number;
  touch: boolean;
  holdTimer?: ReturnType<typeof setTimeout>;
  lifted: boolean;
  tilt: number;
  clone?: HTMLElement;
  gap?: HTMLElement;
}

function clamp(min: number, max: number, v: number) {
  return Math.max(min, Math.min(max, v));
}

function flipRects(elements: Element[], mutate: () => void) {
  const before = new Map(elements.map((el) => [el, el.getBoundingClientRect()]));
  mutate();
  elements.forEach((el) => {
    const old = before.get(el);
    if (!old) return;
    const now = el.getBoundingClientRect();
    const x = old.left - now.left;
    const y = old.top - now.top;
    if (x || y) {
      el.animate(
        [{ transform: `translate(${x}px,${y}px)` }, { transform: 'none' }],
        { duration: 320, easing: 'cubic-bezier(.2,.9,.25,1)' },
      );
    }
  });
}

export function attachBoardDrag(root: HTMLElement, handlers: BoardDragHandlers): () => void {
  let g: DragSession | null = null;
  let lastDropAt = -1000;

  function flippables(): Element[] {
    return Array.from(root.querySelectorAll('.card, .gap'));
  }

  function lift() {
    if (!g) return;
    g.lifted = true;
    const sheet = g.card.closest<HTMLElement>('.sheet');
    g.fromColumn = Number(sheet?.dataset.c ?? 0);
    const clone = g.card.cloneNode(true) as HTMLElement;
    clone.classList.add('fly');
    Object.assign(clone.style, {
      width: `${g.rect.width}px`,
      left: `${g.rect.left}px`,
      top: `${g.rect.top}px`,
      transform: 'scale(1.03)',
    });
    document.body.appendChild(clone);
    g.clone = clone;

    const gap = document.createElement('div');
    gap.className = 'gap';
    gap.style.height = `${g.rect.height}px`;
    g.card.insertAdjacentElement('afterend', gap);
    g.gap = gap;

    g.card.style.display = 'none';
    navigator.vibrate?.(12);
  }

  function onPointerDown(e: PointerEvent) {
    const target = e.target as HTMLElement;
    const card = target.closest<HTMLElement>('.card');
    if (!card || !card.dataset.taskId || e.button || target.closest('.bx')) return;
    const rect = card.getBoundingClientRect();
    g = {
      card,
      taskId: Number(card.dataset.taskId),
      fromColumn: 0,
      rect,
      dx: e.clientX - rect.left,
      dy: e.clientY - rect.top,
      startX: e.clientX,
      startY: e.clientY,
      prevX: e.clientX,
      touch: e.pointerType === 'touch',
      lifted: false,
      tilt: 0,
    };
    if (g.touch) {
      const session = g;
      session.holdTimer = setTimeout(() => {
        if (g === session) lift();
      }, 260);
    }
  }

  function onPointerMove(e: PointerEvent) {
    if (!g) return;
    if (!g.lifted) {
      if (Math.hypot(e.clientX - g.startX, e.clientY - g.startY) < 6) return;
      if (g.touch) {
        clearTimeout(g.holdTimer);
        g = null;
        return;
      }
      lift();
    }
    if (!g.clone || !g.gap) return;
    const v = e.clientX - g.prevX;
    g.prevX = e.clientX;
    g.tilt += (clamp(-9, 9, v * 0.9) - g.tilt) * 0.3;
    Object.assign(g.clone.style, {
      left: `${e.clientX - g.dx}px`,
      top: `${e.clientY - g.dy}px`,
      transform: `rotate(${g.tilt.toFixed(1)}deg) scale(1.03)`,
    });

    const sheetEl = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('.sheet') ?? null;
    root.querySelectorAll('.sheet').forEach((s) => s.classList.toggle('over', s === sheetEl));
    if (!sheetEl) return;
    const list = sheetEl.querySelector<HTMLElement>('.list');
    if (!list) return;
    const y = e.clientY - g.dy + g.rect.height / 2;
    const siblingCards = Array.from(list.querySelectorAll<HTMLElement>('.card')).filter((c) => c !== g!.card);
    const beforeEl = siblingCards.find((c) => {
      const r = c.getBoundingClientRect();
      return y < r.top + r.height / 2;
    }) ?? null;
    if (g.gap.parentElement !== list || g.gap.nextSibling !== beforeEl) {
      flipRects(flippables(), () => list.insertBefore(g!.gap!, beforeEl));
    }
  }

  function onPointerUp() {
    if (!g) return;
    clearTimeout(g.holdTimer);
    if (!g.lifted) {
      g = null;
      return;
    }
    const { card, clone, gap, taskId, fromColumn } = g;
    g = null;
    root.querySelectorAll('.sheet').forEach((s) => s.classList.remove('over'));
    if (!clone || !gap) return;
    const sheetEl = gap.closest<HTMLElement>('.sheet');
    const toColumn = Number(sheetEl?.dataset.c ?? fromColumn);
    const siblings = Array.from(gap.parentElement!.children);
    const idx = siblings.indexOf(gap);
    const nextSibling = siblings[idx + 1] as HTMLElement | undefined;
    const beforeTaskId = nextSibling?.dataset.taskId ? Number(nextSibling.dataset.taskId) : null;
    const gapRect = gap.getBoundingClientRect();

    clone.getAnimations().forEach((a) => a.cancel());
    const flight = clone.animate(
      [
        { left: clone.style.left, top: clone.style.top, transform: clone.style.transform },
        { left: `${gapRect.left}px`, top: `${gapRect.top}px`, transform: 'none' },
      ],
      { duration: 230, easing: 'cubic-bezier(.2,.9,.25,1)' },
    );
    flight.onfinish = () => clone.remove();

    gap.remove();
    card.removeAttribute('style');
    lastDropAt = performance.now();
    handlers.beforeReorder();
    handlers.onDrop(taskId, toColumn, beforeTaskId);
  }

  function onClick(e: MouseEvent) {
    const target = e.target as HTMLElement;
    const card = target.closest<HTMLElement>('.card');
    if (!card || !card.dataset.taskId) return;
    const taskId = Number(card.dataset.taskId);
    const checklistRow = target.closest<HTMLElement>('p.ck .bx')?.closest<HTMLElement>('p.ck');
    const doneBox = target.closest('.m .bx');
    if (checklistRow) {
      const index = Array.from(card.querySelectorAll('p.ck')).indexOf(checklistRow);
      handlers.onToggleChecklistRow(taskId, index);
      return;
    }
    if (doneBox) {
      handlers.beforeReorder();
      handlers.onToggleDone(taskId);
      return;
    }
    if (performance.now() - lastDropAt > 300) handlers.onOpenTask(taskId);
  }

  function onKeyDown(e: KeyboardEvent) {
    const target = e.target as HTMLElement;
    const card = target.closest<HTMLElement>('.card');
    if (!card || !card.dataset.taskId) return;
    const taskId = Number(card.dataset.taskId);
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handlers.onOpenTask(taskId);
      return;
    }
    const delta = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!delta) return;
    const sheet = card.closest<HTMLElement>('.sheet');
    const col = Number(sheet?.dataset.c ?? 0);
    const to = col + delta;
    if (to < 0 || to > 2) return;
    e.preventDefault();
    handlers.beforeReorder();
    handlers.onArrowMove(taskId, to);
    requestAnimationFrame(() => {
      root.querySelector<HTMLElement>(`[data-task-id="${taskId}"]`)?.focus();
    });
  }

  function onTouchMove(e: TouchEvent) {
    if (g?.lifted) e.preventDefault();
  }

  root.addEventListener('pointerdown', onPointerDown);
  root.addEventListener('click', onClick);
  root.addEventListener('keydown', onKeyDown);
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
  window.addEventListener('touchmove', onTouchMove, { passive: false });

  return () => {
    root.removeEventListener('pointerdown', onPointerDown);
    root.removeEventListener('click', onClick);
    root.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerUp);
    window.removeEventListener('touchmove', onTouchMove);
    if (g?.clone) g.clone.remove();
    if (g?.gap) g.gap.remove();
    if (g?.card) g.card.removeAttribute('style');
  };
}
