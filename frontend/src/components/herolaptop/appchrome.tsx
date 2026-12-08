'use client';

import { THEME } from './theme';

export const CHROME_HEIGHT = 36;

export default function AppChrome({ title = 'Valex', initials = 'JD' }: { title?: string; initials?: string }) {
  return (
    <div
      className="relative flex w-full flex-shrink-0 items-center justify-between px-4"
      style={{ height: CHROME_HEIGHT, background: THEME.surfaceAlt, borderBottom: `1px solid ${THEME.line}` }}
    >
      <div className="flex items-center gap-[6px]">
        <span className="h-[11px] w-[11px] rounded-full" style={{ background: '#ff5f57' }} />
        <span className="h-[11px] w-[11px] rounded-full" style={{ background: '#febc2e' }} />
        <span className="h-[11px] w-[11px] rounded-full" style={{ background: '#28c840' }} />
      </div>
      <div
        className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-[13px] font-medium"
        style={{ color: THEME.muted }}
      >
        {title}
      </div>
      <div
        className="flex h-5 w-5 items-center justify-center rounded-full text-[9px] font-bold"
        style={{ background: THEME.amber, color: THEME.bg }}
      >
        {initials}
      </div>
    </div>
  );
}
