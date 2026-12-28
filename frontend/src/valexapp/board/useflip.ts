import { useCallback, useLayoutEffect, useRef } from 'react';

/**
 * FLIP for the board's cards: capture every card's rect right before a store
 * mutation that might reorder or move them between columns, then - once React
 * has re-rendered - animate each card (matched by data-task-id, not by DOM
 * node identity, since a card can mount in a different column's list) from
 * its old position to its new one. Same duration/easing as the preview's
 * flip() in index.html.
 */
export function useCardFlip(containerRef: React.RefObject<HTMLElement | null>) {
  const pending = useRef<Map<number, DOMRect> | null>(null);

  const capture = useCallback(() => {
    const root = containerRef.current;
    if (!root) return;
    const map = new Map<number, DOMRect>();
    root.querySelectorAll<HTMLElement>('[data-task-id]').forEach((el) => {
      map.set(Number(el.dataset.taskId), el.getBoundingClientRect());
    });
    pending.current = map;
  }, [containerRef]);

  useLayoutEffect(() => {
    const before = pending.current;
    pending.current = null;
    if (!before) return;
    const root = containerRef.current;
    if (!root) return;
    root.querySelectorAll<HTMLElement>('[data-task-id]').forEach((el) => {
      const old = before.get(Number(el.dataset.taskId));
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
  });

  return capture;
}
