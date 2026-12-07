import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        background: "var(--background)",
        foreground: "var(--foreground)",
        // Light warm theme tokens - see globals.css :root for values
        bg: "var(--bg)",
        surface: "var(--surface)",
        ink: "var(--ink)",
        muted: "var(--muted)",
        line: "var(--line)",
        accent: "var(--accent)",
        pastel: {
          lavender: "var(--pastel-lavender)",
          yellow: "var(--pastel-yellow)",
          mint: "var(--pastel-mint)",
          peach: "var(--pastel-peach)",
          gray: "var(--pastel-gray)",
        },
        // Desk scene signature palette - stays dark/warm by design
        desk: {
          bg: "var(--desk-bg)",
          surface: "var(--desk-surface)",
          ink: "var(--desk-ink)",
          muted: "var(--desk-muted)",
          line: "var(--desk-line)",
          amber: "var(--desk-amber)",
        },
      },
      fontFamily: {
        handwriting: ["var(--font-handwriting)", "cursive"],
        sans: ["var(--font-inter)", "Helvetica Neue", "Arial", "system-ui", "sans-serif"],
        heading: ["var(--font-inter-tight)", "var(--font-inter)", "Helvetica Neue", "Arial", "sans-serif"],
      },
      borderRadius: {
        card: "8px",
        btn: "6px",
      },
      boxShadow: {
        card: "0 1px 3px rgba(26,26,26,.08), 0 1px 2px rgba(26,26,26,.06)",
      },
      transitionDuration: {
        fast: "140ms",
        DEFAULT: "200ms",
        slow: "260ms",
      },
      transitionTimingFunction: {
        smooth: "cubic-bezier(.3,.7,.4,1)",
      },
    },
  },
  plugins: [],
};
export default config;
