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
      includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png'],
      workbox: {
        // Pozele de la „Ghicește artistul” NU intră în precache: s-ar descărca toate la instalare (și s-ar
        // vedea dinainte). Le încarcă battle-ul, câte una, de pe Storage (bucket artist-faces; în mock din
        // public/artist-faces/). globPatterns e cel implicit, scris explicit; globIgnores le exclude oricum.
        // Iconițele (includeAssets + manifest) intră separat în precache, nu prin globPatterns.
        globPatterns: ['**/*.{js,wasm,css,html}'],
        globIgnores: ['**/artist-faces/**', '**/*.webp'],
      },
      manifest: {
        name: 'QueueUp',
        short_name: 'QueueUp',
        description: 'Fă-ți echipă la coadă la festival.',
        theme_color: '#0f0a1e',
        background_color: '#0f0a1e',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        // iconița „bilet cu brățară” (public/icons/icon.svg); PNG-urile sunt randate din SVG.
        // maskable = același desen mai mic, ca Android să-l poată decupa în cerc fără să taie biletul.
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icons/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
      },
    }),
  ],
  server: { host: true },
})
