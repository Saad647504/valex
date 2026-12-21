// Shared design tokens for the logged-in app - mirrors the CSS vars in
// globals.css (--bg/--surface/--ink/--muted/--line/--cta/--pastel-*) so
// components that need JS-side color values (SVG strokes, canvas/chart
// fills, inline styles) stay in lockstep with the Tailwind utility classes
// instead of hardcoding a second copy of the palette. Matches the landing's
// bento app-window look (see components/landing/featuresbento.tsx + the
// herolaptop THEME it imports) - same cream surface, same amber CTA.
export const APP_THEME = {
  bg: '#f7f3ec',
  surface: '#fffdf8',
  ink: '#1a1a1a',
  muted: '#6b6b6b',
  line: '#e5dfd3',
  cta: '#d98c3f',
  ctaSoft: 'rgba(217,140,63,0.14)',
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
} as const;
