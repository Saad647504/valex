// Shared light warm theme for the hero laptop screens - matches the site's
// own light theme (off-white backgrounds, near-black text, thin warm
// borders, muted pastel accents), so the app window reads as the same
// product as the rest of the page instead of a different-looking mockup.
export const THEME = {
  bg: '#f8f4ea',
  surface: '#fffdf8',
  surfaceAlt: '#f1ead9',
  ink: '#1a1a1a',
  muted: '#746b5e',
  line: 'rgba(26,26,26,0.09)',
  amber: '#d98c3f',
  amberSoft: 'rgba(217,140,63,0.14)',
  pastel: {
    lavender: '#e4defa',
    yellow: '#fdf0c4',
    mint: '#d9f2e3',
    peach: '#fde2d4',
    gray: '#e9e7e2',
  },
  pastelInk: {
    lavender: '#6b5ca8',
    yellow: '#8a6d1f',
    mint: '#2f7a53',
    peach: '#b5572f',
    gray: '#5c5648',
  },
  priority: { high: '#c96658', medium: '#b9842f', low: '#4f9468' } as Record<string, string>,
};
