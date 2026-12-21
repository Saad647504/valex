import type { Config } from "tailwindcss";

const config: Config = {
    darkMode: ["class"],
    content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
  	extend: {
  		colors: {
  			background: 'hsl(var(--background))',
  			foreground: 'hsl(var(--foreground))',
  			bg: 'var(--bg)',
  			surface: 'var(--surface)',
  			ink: 'var(--ink)',
  			muted: {
  				DEFAULT: 'hsl(var(--muted))',
  				foreground: 'hsl(var(--muted-foreground))'
  			},
  			line: 'var(--line)',
  			accent: {
  				DEFAULT: 'hsl(var(--accent))',
  				foreground: 'hsl(var(--accent-foreground))'
  			},
  			cta: 'rgb(var(--cta) / <alpha-value>)',
  			pastel: {
  				lavender: 'var(--pastel-lavender)',
  				yellow: 'var(--pastel-yellow)',
  				mint: 'var(--pastel-mint)',
  				peach: 'var(--pastel-peach)',
  				gray: 'var(--pastel-gray)'
  			},
  			desk: {
  				bg: 'rgb(var(--desk-bg) / <alpha-value>)',
  				surface: 'rgb(var(--desk-surface) / <alpha-value>)',
  				ink: 'rgb(var(--desk-ink) / <alpha-value>)',
  				muted: 'rgb(var(--desk-muted) / <alpha-value>)',
  				line: 'rgb(var(--desk-line) / <alpha-value>)',
  				amber: 'rgb(var(--desk-amber) / <alpha-value>)'
  			},
  			page1: {
  				bg: 'rgb(var(--page1-bg) / <alpha-value>)',
  				surface: 'rgb(var(--page1-surface) / <alpha-value>)',
  				line: 'rgb(var(--page1-line) / <alpha-value>)',
  				ink: 'rgb(var(--page1-ink) / <alpha-value>)',
  				muted: 'rgb(var(--page1-muted) / <alpha-value>)',
  				amber: 'rgb(var(--page1-amber) / <alpha-value>)'
  			},
  			card: {
  				DEFAULT: 'hsl(var(--card))',
  				foreground: 'hsl(var(--card-foreground))'
  			},
  			popover: {
  				DEFAULT: 'hsl(var(--popover))',
  				foreground: 'hsl(var(--popover-foreground))'
  			},
  			primary: {
  				DEFAULT: 'hsl(var(--primary))',
  				foreground: 'hsl(var(--primary-foreground))'
  			},
  			secondary: {
  				DEFAULT: 'hsl(var(--secondary))',
  				foreground: 'hsl(var(--secondary-foreground))'
  			},
  			destructive: 'hsl(var(--destructive))',
  			border: 'hsl(var(--border))',
  			input: 'hsl(var(--input))',
  			ring: 'hsl(var(--ring))',
  			chart: {
  				'1': 'hsl(var(--chart-1))',
  				'2': 'hsl(var(--chart-2))',
  				'3': 'hsl(var(--chart-3))',
  				'4': 'hsl(var(--chart-4))',
  				'5': 'hsl(var(--chart-5))'
  			},
  			sidebar: {
  				DEFAULT: 'hsl(var(--sidebar-background))',
  				foreground: 'hsl(var(--sidebar-foreground))',
  				primary: 'hsl(var(--sidebar-primary))',
  				'primary-foreground': 'hsl(var(--sidebar-primary-foreground))',
  				accent: 'hsl(var(--sidebar-accent))',
  				'accent-foreground': 'hsl(var(--sidebar-accent-foreground))',
  				border: 'hsl(var(--sidebar-border))',
  				ring: 'hsl(var(--sidebar-ring))'
  			}
  		},
  		fontFamily: {
  			handwriting: [
  				'var(--font-handwriting)',
  				'cursive'
  			],
  			sans: [
  				'var(--font-inter)',
  				'Helvetica Neue',
  				'Arial',
  				'system-ui',
  				'sans-serif'
  			],
  			heading: [
  				'var(--font-inter-tight)',
  				'var(--font-inter)',
  				'Helvetica Neue',
  				'Arial',
  				'sans-serif'
  			]
  		},
  		borderRadius: {
  			card: '8px',
  			btn: '6px',
  			lg: 'var(--radius)',
  			md: 'calc(var(--radius) - 2px)',
  			sm: 'calc(var(--radius) - 4px)'
  		},
  		boxShadow: {
  			card: '0 1px 3px rgba(26,26,26,.08), 0 1px 2px rgba(26,26,26,.06)'
  		},
  		transitionDuration: {
  			fast: '140ms',
  			DEFAULT: '200ms',
  			slow: '260ms'
  		},
  		transitionTimingFunction: {
  			smooth: 'cubic-bezier(.3,.7,.4,1)'
  		}
  	}
  },
  plugins: [require("tailwindcss-animate")],
};
export default config;
