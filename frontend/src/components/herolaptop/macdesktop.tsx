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
          radial-gradient(ellipse 70% 60% at 20% 12%, #ffc27a 0%, transparent 60%),
          radial-gradient(ellipse 85% 70% at 88% 22%, #ff7a3d 0%, transparent 55%),
          radial-gradient(ellipse 90% 85% at 50% 95%, #c2410c 0%, transparent 62%),
          linear-gradient(160deg, #a8441f 0%, #5c1d0a 65%, #3a1206 100%)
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
        background: 'rgba(20,14,9,0.32)',
        backdropFilter: 'blur(6px)',
        WebkitBackdropFilter: 'blur(6px)',
        borderBottom: '1px solid rgba(255,255,255,0.08)',
      }}
    >
      <div className="flex items-center gap-3 text-[11px] font-semibold" style={{ color: 'rgba(255,255,255,0.92)' }}>
        <span className="font-extrabold">Valex</span>
        {MENU_ITEMS.map(item => (
          <span key={item} className="font-medium" style={{ color: 'rgba(255,255,255,0.58)' }}>{item}</span>
        ))}
      </div>
      <div className="flex items-center gap-2 text-[11px] font-medium" style={{ color: 'rgba(255,255,255,0.8)' }}>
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
      style={{ bottom: 10, background: 'rgba(255,255,255,0.14)', backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)', border: '1px solid rgba(255,255,255,0.18)' }}
    >
      {DOCK_ICONS.map(({ icon: Icon, bg }, i) => (
        <div key={i} className="flex h-9 w-9 items-center justify-center rounded-xl" style={{ background: bg }}>
          <Icon size={16} color="white" />
        </div>
      ))}
      <div className="mx-0.5 h-8 w-px self-center" style={{ background: 'rgba(255,255,255,0.22)' }} />
      <div className="relative flex flex-col items-center" style={{ marginTop: -8 }}>
        <div className="flex h-11 w-11 items-center justify-center rounded-xl" style={{ background: THEME.amber, boxShadow: '0 4px 14px rgba(232,168,85,0.55)' }}>
          <span className="text-[16px] font-extrabold" style={{ color: THEME.bg }}>V</span>
        </div>
        <span className="mt-1 h-1 w-1 rounded-full" style={{ background: 'rgba(255,255,255,0.85)' }} />
      </div>
    </div>
  );
}
