'use client';

import { useEffect } from 'react';
import { useAppRouter } from '../router/useapprouter';

export default function NotFoundView() {
  const { navigate } = useAppRouter();

  useEffect(() => {
    document.title = 'Page not found – Valex';
  }, []);

  return (
    <div className="nf">
      <p className="nf-logo">VALEX</p>
      <h1>This page doesn&rsquo;t exist.</h1>
      <p>Check the address, or go back to the desk.</p>
      <button className="btn" onClick={() => navigate('/')}>
        Back to the desk
      </button>
    </div>
  );
}
