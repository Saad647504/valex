import { ImageResponse } from 'next/og';

export const runtime = 'edge';
export const alt = 'Valex – Real-time project boards for small teams';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          background: '#000000',
          padding: '90px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
          <div
            style={{
              width: 60,
              height: 60,
              borderRadius: 16,
              background: '#15130f',
              border: '1px solid rgba(255,255,255,0.1)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <div style={{ color: '#d98c3f', fontSize: 34, fontWeight: 800 }}>V</div>
          </div>
          <div style={{ display: 'flex', color: '#efe6d6', fontSize: 38, fontWeight: 800, letterSpacing: '-0.02em' }}>
            VALEX
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            marginTop: 52,
            color: '#efe6d6',
            fontSize: 68,
            fontWeight: 800,
            letterSpacing: '-0.02em',
            lineHeight: 1.15,
          }}
        >
          Real-time project boards for small teams
        </div>

        <div style={{ display: 'flex', marginTop: 30, color: '#a89a86', fontSize: 28 }}>
          Drag-and-drop boards, a focus timer, and quick notes — synced instantly across your team.
        </div>
      </div>
    ),
    { ...size }
  );
}
