import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // „prompt”: noi decidem când se reîncarcă (src/lib/pwaUpdate.ts), ca să nu întrerupem un battle
      registerType: 'prompt',
      includeAssets: ['favicon.svg'],
      manifest: {
        name: 'QueueUp',
        short_name: 'QueueUp',
        description: 'Fă-ți echipă la coadă la festival.',
        theme_color: '#0f0a1e',
        background_color: '#0f0a1e',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        icons: [{ src: 'favicon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
      },
    }),
  ],
  server: { host: true },
})
