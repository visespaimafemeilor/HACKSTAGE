/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: { purple: '#7B1F7E', pink: '#E2358E', sand: '#F6EFE4', ink: '#1A1023' },
      },
    },
  },
  plugins: [],
};
