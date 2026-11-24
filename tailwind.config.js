/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        canvas: '#F6F5F1',
        surface: '#FFFFFF',
        subtle: '#EFECE6',
        desk: '#EAE7E0',
        ink: '#18181B',
        muted: '#57534E',
        line: '#E5E3DC',
        brand: {
          50: '#EFF6FF',
          100: '#DBEAFE',
          200: '#BFDBFE',
          300: '#93C5FD',
          400: '#60A5FA',
          500: '#2563EB',
          600: '#1D4ED8',
          700: '#1E40AF',
          800: '#1E3A8A',
          900: '#172554',
        },
      },
      fontFamily: {
        sans: ['Manrope', 'system-ui', '-apple-system', 'sans-serif'],
        gost: ['"Times New Roman"', 'Times', 'serif'],
        mono: ['"JetBrains Mono"', 'Menlo', 'Consolas', 'monospace'],
      },
      boxShadow: {
        page: '0 10px 30px rgba(24, 24, 27, 0.08), 0 1px 4px rgba(24, 24, 27, 0.05)',
        card: '0 1px 3px rgba(24, 24, 27, 0.05), 0 4px 16px rgba(24, 24, 27, 0.04)',
        float: '0 20px 44px -12px rgba(24, 24, 27, 0.16)',
      },
    },
  },
  plugins: [],
};
