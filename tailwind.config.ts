import type { Config } from 'tailwindcss';
import animate from 'tailwindcss-animate';

/**
 * Part A design tokens. The only brand colors are teal #075056 and gold
 * #c0a017: a full teal scale anchored on teal-700, a gold scale anchored
 * on gold-500, and neutrals with a slight teal tint. Semantic tokens
 * (primary, background, …) resolve through CSS variables in
 * app/globals.css so light/dark themes share these same scales.
 */
const teal = {
  '50': '#eff7f7',
  '100': '#d9eded',
  '200': '#b3d9db',
  '300': '#82babe',
  '400': '#4d9aa0',
  '500': '#2b7a82',
  '600': '#16636d',
  '700': '#075056',
  '800': '#06444a',
  '900': '#06373d',
  '950': '#04262b',
} as const;

const gold = {
  '50': '#fbf8e6',
  '100': '#f5ecc3',
  '200': '#ecd98b',
  '300': '#e3c35a',
  '400': '#d9ae2e',
  '500': '#c0a017',
  '600': '#9d8113',
  '700': '#7d6612',
  '800': '#66531a',
  '900': '#584813',
  '950': '#322a08',
} as const;

const ink = {
  '50': '#f7f9f9',
  '100': '#eef3f3',
  '200': '#dbe5e5',
  '300': '#b9c9c9',
  '400': '#8fa6a6',
  '500': '#6b8585',
  '600': '#557070',
  '700': '#465b5b',
  '800': '#3c4c4c',
  '900': '#334040',
  '950': '#1d2a2b',
} as const;

const config: Config = {
  darkMode: ['class'],
  content: [
    './app/**/*.{ts,tsx}',
    './components/**/*.{ts,tsx}',
    './lib/**/*.{ts,tsx}',
    './tests/**/*.{ts,tsx}',
  ],
  theme: {
    container: {
      center: true,
      padding: {
        DEFAULT: '1rem',
        sm: '1.5rem',
        lg: '2rem',
      },
      screens: {
        '2xl': '1400px',
      },
    },
    extend: {
      colors: {
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        primary: {
          DEFAULT: 'hsl(var(--primary))',
          foreground: 'hsl(var(--primary-foreground))',
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))',
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))',
        },
        success: {
          DEFAULT: 'hsl(var(--success))',
          foreground: 'hsl(var(--success-foreground))',
        },
        warning: {
          DEFAULT: 'hsl(var(--warning))',
          foreground: 'hsl(var(--warning-foreground))',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))',
        },
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))',
        },
        gold: {
          DEFAULT: 'hsl(var(--gold))',
          foreground: 'hsl(var(--gold-foreground))',
          ...gold,
        },
        teal,
        ink,
        popover: {
          DEFAULT: 'hsl(var(--popover))',
          foreground: 'hsl(var(--popover-foreground))',
        },
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))',
        },
        chart: {
          '1': 'hsl(var(--chart-1))',
          '2': 'hsl(var(--chart-2))',
          '3': 'hsl(var(--chart-3))',
          '4': 'hsl(var(--chart-4))',
          '5': 'hsl(var(--chart-5))',
        },
      },
      borderRadius: {
        '2xs': '0.25rem',
        xs: '0.375rem',
        sm: 'calc(var(--radius) - 6px)',
        DEFAULT: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        lg: 'var(--radius)',
        xl: 'calc(var(--radius) + 4px)',
        '2xl': 'calc(var(--radius) + 8px)',
        '3xl': 'calc(var(--radius) + 16px)',
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        arabic: ['var(--font-arabic)', 'var(--font-sans)', 'ui-sans-serif', 'sans-serif'],
        mono: ['var(--font-mono)', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      fontSize: {
        display: ['2.75rem', { lineHeight: '1.05', letterSpacing: '-0.02em', fontWeight: '700' }],
        h1: ['2rem', { lineHeight: '1.15', letterSpacing: '-0.015em', fontWeight: '700' }],
        h2: ['1.5rem', { lineHeight: '1.2', letterSpacing: '-0.01em', fontWeight: '700' }],
        h3: ['1.25rem', { lineHeight: '1.3', fontWeight: '600' }],
        h4: ['1rem', { lineHeight: '1.4', fontWeight: '600' }],
        body: ['0.9375rem', { lineHeight: '1.6', fontWeight: '400' }],
        small: ['0.8125rem', { lineHeight: '1.5', fontWeight: '400' }],
      },
      boxShadow: {
        soft: '0 1px 2px 0 rgb(4 38 43 / 0.05), 0 8px 24px -12px rgb(4 38 43 / 0.14)',
        lift: '0 2px 4px -2px rgb(4 38 43 / 0.08), 0 20px 44px -16px rgb(4 38 43 / 0.28)',
        pop: '0 1px 2px rgb(4 38 43 / 0.06), 0 12px 32px -12px rgb(4 38 43 / 0.22)',
        gold: '0 8px 20px -8px rgb(192 160 23 / 0.55)',
      },
      keyframes: {
        'accordion-down': {
          from: { height: '0' },
          to: { height: 'var(--radix-accordion-content-height)' },
        },
        'accordion-up': {
          from: { height: 'var(--radix-accordion-content-height)' },
          to: { height: '0' },
        },
        shimmer: {
          '100%': { transform: 'translateX(100%)' },
        },
        'fade-in': {
          from: { opacity: '0', transform: 'translateY(8px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        'page-in': {
          from: { opacity: '0', transform: 'translateY(6px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
      },
      animation: {
        'accordion-down': 'accordion-down 0.2s ease-out',
        'accordion-up': 'accordion-up 0.2s ease-out',
        'fade-in': 'fade-in 0.4s ease-out both',
        'page-in': 'page-in 0.25s ease-out both',
      },
      transitionProperty: {
        sidebar: 'inline-size, padding',
      },
    },
  },
  plugins: [animate],
};

export default config;
