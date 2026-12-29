import type { Config } from 'tailwindcss';
import animate from 'tailwindcss-animate';

const config: Config = {
  content: ['./src/**/*.{ts,tsx,mdx}'],
  theme: {
    container: {
      center: true,
      padding: { DEFAULT: '1rem', sm: '1.5rem', lg: '2rem' },
      screens: { '2xl': '1280px' },
    },
    extend: {
      colors: {
        navy: {
          50: '#EEF3FB', 100: '#D9E4F5', 200: '#B3C8EB', 300: '#85A3D9', 400: '#4F78C2',
          500: '#2A55A3', 600: '#1B3F82', 700: '#133168', 800: '#0E2650', 900: '#0B2A5B', 950: '#06162F',
        },
        gold: {
          50: '#FBF7EC', 100: '#F5EBCB', 200: '#EBD798', 300: '#E0C06A', 400: '#D4AB45',
          500: '#C9A24B', 600: '#A8812F', 700: '#856325', 800: '#614820', 900: '#3F2F16',
        },
        teal: { 400: '#2DC7BA', 500: '#00A99D', 600: '#00877E' },
        coral: { 400: '#FF7A7E', 500: '#FF5A5F', 600: '#E4393F' },
        ink: '#1B2430',
        mist: '#F3F6FB',
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
        display: ['var(--font-display)', 'Georgia', 'serif'],
      },
      boxShadow: {
        premium: '0 10px 40px -12px rgba(11, 42, 91, 0.25)',
        card: '0 2px 8px -2px rgba(11, 42, 91, 0.10), 0 12px 32px -16px rgba(11, 42, 91, 0.25)',
        glow: '0 0 0 4px rgba(201, 162, 75, 0.25)',
      },
      backgroundImage: {
        'navy-gradient': 'linear-gradient(135deg, #06162F 0%, #0B2A5B 55%, #1B3F82 100%)',
        'gold-gradient': 'linear-gradient(135deg, #E0C06A 0%, #C9A24B 50%, #A8812F 100%)',
      },
      keyframes: {
        'fade-up': {
          '0%': { opacity: '0', transform: 'translateY(16px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        marquee: {
          '0%': { transform: 'translateX(0)' },
          '100%': { transform: 'translateX(-50%)' },
        },
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
        // Used by the red SOLD OUT seal when it appears.
        stamp: {
          '0%': { opacity: '0', transform: 'rotate(-18deg) scale(2)' },
          '60%': { opacity: '1', transform: 'rotate(-18deg) scale(0.94)' },
          '100%': { opacity: '1', transform: 'rotate(-18deg) scale(1)' },
        },
      },
      animation: {
        'fade-up': 'fade-up 0.6s ease-out both',
        marquee: 'marquee 35s linear infinite',
        shimmer: 'shimmer 2s linear infinite',
        stamp: 'stamp 0.45s ease-out both',
      },
    },
  },
  plugins: [animate],
};

export default config;