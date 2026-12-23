/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{vue,js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        primary: {
          50: '#fafafa',
          100: '#f4f4f5',
          200: '#e4e4e7',
          300: '#d4d4d8',
          400: '#a1a1aa',
          500: '#71717a',
          600: '#52525b',
          700: '#3f3f46',
          800: '#27272a',
          900: '#18181b',
          950: '#09090b'
        },
        brand: {
          black: '#111111',
          'black-hover': '#0a0a0a',
          'black-active': '#000000'
        },
        gray: {
          50: '#fafafa',
          100: '#f4f4f5',
          200: '#e4e4e7',
          300: '#d4d4d8',
          400: '#a1a1aa',
          500: '#71717a',
          600: '#52525b',
          700: '#3f3f46',
          800: '#27272a',
          900: '#18181b',
          950: '#09090b'
        },
        dark: {
          50: '#fafafa',
          100: '#f4f4f5',
          200: '#e4e4e7',
          300: '#d4d4d8',
          400: '#a1a1aa',
          500: '#71717a',
          600: '#52525b',
          700: '#3f3f46',
          800: '#27272a',
          900: '#18181b',
          950: '#0a0a0a'
        },
        // Semantic status (Leonardo contrast targets: 600 on white >= 4.5:1)
        success: { 50:'#f0fdf4',100:'#dcfce7',500:'#15803d',600:'#166534',700:'#14532d' } /* 500 白底 5.0:1 */,
        warning: { 50:'#fffbeb',100:'#fef3c7',500:'#b45309',600:'#92400e',700:'#78350f' } /* 500 白底 5.0:1 */,
        // shadcn/ui-style semantic tokens, values live in main.css :root
        background:'hsl(var(--background))', foreground:'hsl(var(--foreground))',
        card:{DEFAULT:'hsl(var(--card))','foreground':'hsl(var(--card-foreground))'},
        popover:{DEFAULT:'hsl(var(--popover))','foreground':'hsl(var(--popover-foreground))'},
        muted:{DEFAULT:'hsl(var(--muted))','foreground':'hsl(var(--muted-foreground))'},
        accent:{DEFAULT:'hsl(var(--accent))','foreground':'hsl(var(--accent-foreground))'},
        destructive:{DEFAULT:'hsl(var(--destructive))','foreground':'hsl(var(--destructive-foreground))'},
        border:'hsl(var(--border))', input:'hsl(var(--input))', ring:'hsl(var(--ring))',
        error: {
          50: '#fef2f2',
          100: '#fee2e2',
          500: '#ef4444',
          600: '#dc2626',
          700: '#b91c1c'
        }
      },
      fontFamily: {
        'sans': ['Geist Sans', '-apple-system', 'SF Pro Display', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans SC', 'sans-serif'],
        'apple': ['Geist Sans', '-apple-system', 'SF Pro Display', 'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', 'sans-serif'],
        'display': ['Geist Sans', '-apple-system', 'SF Pro Display', 'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', 'sans-serif'],
        'chinese': ['PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans SC', 'WenQuanYi Micro Hei', 'sans-serif']
      },
      borderRadius: {
        'control': '10px', 'card': '14px', 'panel': '18px',
        'apple': '12px',
        'apple-lg': '14px',
        'apple-xl': '16px',
        'apple-2xl': '18px',
        'apple-hero': '20px',
        sm:'calc(var(--radius) - 4px)', md:'calc(var(--radius) - 2px)', lg:'var(--radius)', xl:'calc(var(--radius) + 4px)'
      },
      spacing: { 'touch': '2.75rem', 'gutter': '1.25rem' },
      minHeight: { 'touch': '2.75rem' },
      minWidth: { 'touch': '2.75rem' },
      letterSpacing: {
        'label': '0.12em',
        'label-lg': '0.16em',
        'display': '0.2em'
      },
      fontSize: {
        'meta': ['12px', { lineHeight: '1.5', letterSpacing: '0.01em' }],
        'body-sm': ['13px', { lineHeight: '1.6' }],
        'body': ['14px', { lineHeight: '1.7' }]
      },
      boxShadow: {
        'xs': '0 1px 2px rgba(24, 24, 27, 0.05)',
        'sm': '0 1px 2px rgba(24, 24, 27, 0.05), 0 1px 3px rgba(24, 24, 27, 0.04)',
        'md': '0 2px 4px rgba(24, 24, 27, 0.05), 0 4px 12px rgba(24, 24, 27, 0.06)',
        'lg': '0 4px 8px rgba(24, 24, 27, 0.05), 0 12px 24px rgba(24, 24, 27, 0.08)',
        'xl': '0 8px 16px rgba(24, 24, 27, 0.06), 0 16px 32px rgba(24, 24, 27, 0.09)',
        '2xl': '0 12px 24px rgba(24, 24, 27, 0.08), 0 24px 48px rgba(24, 24, 27, 0.10)',
        'apple': '0 1px 3px 0 rgba(24, 24, 27, 0.08), 0 1px 2px 0 rgba(24, 24, 27, 0.04)',
        'apple-md': '0 4px 6px -1px rgba(24, 24, 27, 0.08), 0 2px 4px -1px rgba(24, 24, 27, 0.05)',
        'apple-lg': '0 4px 8px rgba(24, 24, 27, 0.05), 0 12px 24px rgba(24, 24, 27, 0.08)',
        'apple-xl': '0 8px 16px rgba(24, 24, 27, 0.06), 0 16px 32px rgba(24, 24, 27, 0.09)',
        'apple-inner': 'inset 0 2px 4px 0 rgba(24, 24, 27, 0.06)',
        'apple-glow': '0 0 0 1px rgba(24, 24, 27, 0.08), 0 4px 6px -1px rgba(24, 24, 27, 0.08)'
      },
      backdropBlur: {
        'apple': '10px',
        'apple-lg': '16px'
      },
      transitionTimingFunction: { 'out-soft': 'cubic-bezier(0.16, 1, 0.3, 1)' },
      transitionDuration: { 'fast': '150ms', 'base': '200ms', 'slow': '280ms' },
      animation: {
        'fade-in': 'fadeIn 200ms ease-out',
        'slide-up': 'slideUp 240ms cubic-bezier(0.16, 1, 0.3, 1)',
        'scale-in': 'scaleIn 180ms ease-out',
        'bounce-gentle': 'scaleIn 240ms ease-out',
        'pulse-soft': 'pulseSoft 2.4s ease-in-out infinite',
        'shimmer': 'pulseSoft 1.8s ease-in-out infinite'
      }
    },
  },
  plugins: [],
}
