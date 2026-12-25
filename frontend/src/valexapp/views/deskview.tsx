'use client';

import { useEffect } from 'react';
import { useAppRouter } from '../router/useapprouter';

/**
 * Placeholder for the desk scene - the full lamplight/laptop/flight-into-the-app
 * experience is next up (BUILD.md point 2, "desk and the flight into the
 * laptop"). For now this just proves routing and gets you into the real app.
 */
export default function DeskView({ hidden }: { hidden?: boolean }) {
  const { navigate } = useAppRouter();
  useEffect(() => {
    if (!hidden) document.title = 'Valex';
  }, [hidden]);
  return (
    <div id="home" hidden={hidden} data-view="Desk" style={{ padding: 24, fontFamily: 'monospace', color: '#fbf4e4', background: '#11110d', minHeight: '100dvh' }}>
      <h1>Desk</h1>
      <button className="yb try" onClick={() => navigate('/app/board')}>
        Try the demo
      </button>
    </div>
  );
}
