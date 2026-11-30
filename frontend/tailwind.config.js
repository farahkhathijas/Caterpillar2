/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        cat: {
          yellow: '#FFCC00',
          yellowHover: '#E6B800',
          bg: '#101010',
          sidebar: '#171717',
          card: '#202020',
          secondary: '#292929',
          border: '#2E2E2E',
          text: '#FFFFFF',
          muted: '#A3A3A3',
          online: '#22C55E',
          offline: '#EF4444',
          warning: '#F59E0B',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
