import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // „autoUpdate”: service worker-ul nou intră singur (skipWaiting + clientsClaim), și pe telefoanele cu o
      // versiune veche a aplicației. Doar reîncărcarea paginii o alegem noi (src/lib/pwaUpdate.ts), ca să nu
      // întrerupem un battle. Cu „prompt”, versiunile vechi rămâneau blocate: nu știau să-l lase să intre.
      registerType: 'autoUpdate',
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
