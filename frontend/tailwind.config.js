/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Plus Jakarta Sans"', 'Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'Menlo', 'Consolas', 'monospace'],
      },
      colors: {
        // Brand indigo (replaces the old sky scale).
        primary: {
          50: '#f5f2ff', 100: '#ebe5fe', 200: '#d6cbfa', 300: '#b9a6f5', 400: '#9279ec',
          500: '#7a5de6', 600: '#6a4fe0', 700: '#5439c4', 800: '#3f2a99', 900: '#2f1f75', 950: '#1b1245',
        },
        secondary: {
          50: '#f0fdfa', 100: '#ccfbf1', 200: '#99f6e4', 300: '#5eead4', 400: '#2dd4bf',
          500: '#14b8a6', 600: '#0d9488', 700: '#0f766e', 800: '#115e59', 900: '#134e4a', 950: '#042f2e',
        },
        // Cool slate greys.
        gray: {
          50: '#faf9fd', 100: '#efecf8', 200: '#e2def0', 300: '#d3cde8', 400: '#a39cc4',
          500: '#766f98', 600: '#5a547c', 700: '#453f68', 800: '#2c2750', 900: '#1f1a3d',
        },
        canvas: '#f7f6fc',
        chrome: '#e9e4fa',
        panel: '#ffffff',
        sunken: '#e6e2f5',
        text: '#1f1a3d',
        mute: '#766f98',
        faint: '#d3cde8',
        line: 'var(--line)',
        'line-2': 'var(--line-2)',
        brand: { DEFAULT: '#6a4fe0', 600: '#5439c4', soft: '#efeafd', ink: '#3f2a99' },
        gold: { DEFAULT: '#ff9f80', 600: '#f08a68', ink: '#2e1008' },
        nav: { DEFAULT: '#1f1a3d', 2: '#ffffff', text: '#766f98' },
      },
      borderRadius: { DEFAULT: '10px', xl: '14px', '2xl': '18px' },
      boxShadow: {
        card: 'var(--shadow-card)',
        float: 'var(--shadow-float)',
      },
      keyframes: { 'panel-in': { from: { opacity: '0', transform: 'translateY(16px) scale(0.98)' }, to: { opacity: '1', transform: 'translateY(0) scale(1)' } }, 'rise': { from: { opacity: '0', transform: 'translateY(8px)' }, to: { opacity: '1', transform: 'translateY(0)' } }, 'tip-in': { from: { opacity: '0', scale: '0.96' }, to: { opacity: '1', scale: '1' } } },
      animation: { rise: 'rise 420ms cubic-bezier(0.22, 0.8, 0.24, 1) both' },
      transitionTimingFunction: { brand: 'cubic-bezier(0.22, 0.8, 0.24, 1)' },
    },
  },
  plugins: [],
}
