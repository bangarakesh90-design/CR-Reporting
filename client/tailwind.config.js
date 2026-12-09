/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        // Carbon Interactive (primary blue replaces orange)
        primary: '#0f62fe',
        'primary-hover': '#0353e9',
        'primary-active': '#002d9c',
        'on-primary': '#ffffff',
        // Carbon text
        'on-surface': '#161616',
        'text-secondary': '#525252',
        'text-muted': '#6f6f6f',
        // Carbon backgrounds
        surface: '#f4f4f4',
        'layer-01': '#ffffff',
        'layer-02': '#f4f4f4',
        'layer-03': '#e0e0e0',
        // Carbon borders
        'border-subtle': '#e0e0e0',
        'border-strong': '#8d8d8d',
        // Legacy aliases (keep for backward compat)
        secondary: '#393939',
        'surface-variant': '#e0e0e0',
        'surface-container-lowest': '#ffffff',
        'surface-container-low': '#f4f4f4',
        'surface-container': '#e0e0e0',
        'surface-container-high': '#c6c6c6',
        'surface-container-highest': '#a8a8a8',
        outline: '#8d8d8d',
        'outline-variant': '#e0e0e0',
        // Carbon semantic
        error: '#da1e28',
        'on-error': '#ffffff',
        tertiary: '#0043ce',
        'support-success': '#24a148',
        'support-warning': '#f1c21b',
        'support-info': '#0043ce',
        // Sidebar
        'shell-bg': '#161616',
        'shell-text': '#f4f4f4',
        'shell-muted': '#c6c6c6',
        'shell-border': '#393939',
        'shell-hover': '#262626',
      },
      fontFamily: {
        sans: ['IBM Plex Sans', 'Inter', 'Segoe UI', 'Arial', 'sans-serif'],
      },
      borderRadius: {
        DEFAULT: '0',
        none: '0',
        sm: '2px',
        md: '2px',
        lg: '2px',
        xl: '2px',
        full: '9999px',
      },
      boxShadow: {
        'level-1': '0 1px 2px rgba(0,0,0,0.08)',
        'level-2': '0 4px 12px rgba(0,0,0,0.12)',
        'level-3': '0 8px 24px rgba(0,0,0,0.16)',
      },
      fontSize: {
        'body-base': ['14px', { lineHeight: '20px', fontWeight: '400' }],
        'body-sm':   ['13px', { lineHeight: '18px', fontWeight: '400' }],
        'label-caps': ['11px', { lineHeight: '16px', letterSpacing: '0.08em', fontWeight: '600' }],
        'display-lg': ['32px', { lineHeight: '40px', letterSpacing: '-0.01em', fontWeight: '400' }],
        'headline-md': ['20px', { lineHeight: '28px', letterSpacing: '0', fontWeight: '400' }],
      },
    },
  },
  plugins: [],
};
