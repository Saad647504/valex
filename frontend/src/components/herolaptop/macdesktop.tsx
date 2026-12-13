'use client';

import { Folder, MessageCircle, Mail, Calendar, Image as ImageIcon, Settings, Wifi, BatteryFull } from 'lucide-react';
import { THEME } from './theme';

const MENU_ITEMS = ['File', 'Edit', 'View', 'Window', 'Help'];

export const MENU_BAR_HEIGHT = 22;

export function Wallpaper() {
  return (
    <div
      className="absolute inset-0"
      style={{
        background: `
          radial-gradient(ellipse 120% 40% at 30% 35%, rgba(255,255,255,0.16) 0%, transparent 60%),
          radial-gradient(ellipse 120% 40% at 68% 78%, rgba(255,255,255,0.1) 0%, transparent 60%),
          radial-gradient(ellipse 70% 60% at 18% 12%, #fde8c8 0%, transparent 58%),
          radial-gradient(ellipse 80% 65% at 82% 20%, #f3c381 0%, transparent 55%),
          radial-gradient(ellipse 95% 75% at 50% 65%, #e8a855 0%, transparent 60%),
          radial-gradient(ellipse 100% 80% at 50% 105%, #c9794f 0%, transparent 58%),
          linear-gradient(165deg, #f6dfc0 0%, #e8a855 42%, #c9794f 78%, #a85d3f 100%)
        `,
      }}
    />
  );
}

export function MenuBar() {
  return (
    <div
      className="absolute left-0 top-0 z-20 flex items-center justify-between px-3"
      style={{
        width: '100%',
        height: MENU_BAR_HEIGHT,
        background: 'rgba(255,250,240,0.5)',
        backdropFilter: 'blur(8px)',
        WebkitBackdropFilter: 'blur(8px)',
        borderBottom: '1px solid rgba(26,26,26,0.07)',
      }}
    >
      <div className="flex items-center gap-3 text-[11px] font-semibold" style={{ color: 'rgba(26,26,26,0.85)' }}>
        <span className="font-extrabold">Valex</span>
        {MENU_ITEMS.map(item => (
          <span key={item} className="font-medium" style={{ color: 'rgba(26,26,26,0.5)' }}>{item}</span>
        ))}
      </div>
      <div className="flex items-center gap-2 text-[11px] font-medium" style={{ color: 'rgba(26,26,26,0.72)' }}>
        <Wifi size={11} />
        <BatteryFull size={13} />
        <span>9:41</span>
      </div>
    </div>
  );
}

const DOCK_ICONS = [
  { icon: Folder, bg: '#5b9bd5' },
  { icon: MessageCircle, bg: '#4ade80' },
  { icon: Mail, bg: '#60a5fa' },
  { icon: Calendar, bg: '#f87171' },
  { icon: ImageIcon, bg: '#a78bfa' },
  { icon: Settings, bg: '#9ca3af' },
];

export function Dock() {
  return (
    <div
      className="absolute left-1/2 z-20 flex -translate-x-1/2 items-end gap-2.5 rounded-2xl px-3 py-2"
      style={{ bottom: 10, background: 'rgba(255,255,255,0.32)', backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)', border: '1px solid rgba(255,255,255,0.4)' }}
    >
      {DOCK_ICONS.map(({ icon: Icon, bg }, i) => (
        <div key={i} className="flex h-9 w-9 items-center justify-center rounded-xl" style={{ background: bg }}>
          <Icon size={16} color="white" />
        </div>
      ))}
      <div className="mx-0.5 h-8 w-px self-center" style={{ background: 'rgba(26,26,26,0.14)' }} />
      <div className="relative flex flex-col items-center" style={{ marginTop: -8 }}>
        <div className="flex h-11 w-11 items-center justify-center rounded-xl" style={{ background: THEME.amber, boxShadow: '0 4px 14px rgba(217,140,63,0.55)' }}>
          <span className="text-[16px] font-extrabold" style={{ color: '#fff' }}>V</span>
        </div>
        <span className="mt-1 h-1 w-1 rounded-full" style={{ background: 'rgba(26,26,26,0.5)' }} />
      </div>
    </div>
  );
}
