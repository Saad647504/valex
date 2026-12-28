'use client';

import { useDemoState, useDemoStore } from '@/data';
import Waiting from '../chrome/waiting';
import { useAppRouter } from '../router/useapprouter';

/**
 * What Focus, AI, Analytics and Team show instead of their real content
 * when there's no active project to show it for - same three states
 * BoardView already handles (a load that failed, one still in flight, and
 * a brand new account with nothing yet), so none of them ever just
 * render nothing.
 */
export default function NoProjectState({ pageId, hidden }: { pageId: string; hidden?: boolean }) {
  const state = useDemoState();
  const store = useDemoStore();
  const { navigate } = useAppRouter();

  if (state.loadStatus === 'failed') {
    return (
      <section className="page" id={pageId} hidden={hidden}>
        <div className="empty-state">
          <p>Couldn&rsquo;t load your projects.</p>
          <button className="yb" type="button" onClick={() => store.retryLoad()}>
            Try again
          </button>
        </div>
      </section>
    );
  }
  if (state.loadStatus === 'loading') {
    return (
      <section className="page" id={pageId} hidden={hidden}>
        <Waiting>Getting your projects</Waiting>
      </section>
    );
  }
  return (
    <section className="page" id={pageId} hidden={hidden}>
      <div className="empty-state">
        <h1>Name your first project.</h1>
        <button className="yb" type="button" onClick={() => navigate('/app/board')}>
          Go to the board
        </button>
      </div>
    </section>
  );
}
