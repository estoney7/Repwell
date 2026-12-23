/// <reference types="vitest" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// base './' lets the built app run from any folder (GitHub Pages, a subpath, or locally).
export default defineConfig({
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Repwell',
        short_name: 'Repwell',
        description: 'Strength workout tracker',
        theme_color: '#0b0d10',
        background_color: '#0b0d10',
        display: 'standalone',
        start_url: './',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml' }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,json,woff2}'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        clientsClaim: true,
        // Shows the rest alert pushed by push-server/ when a rest timer ends.
        importScripts: ['push-sw.js'],
        skipWaiting: true,
        runtimeCaching: [
          {
            // Exercise photos from the public domain Free Exercise DB, cached after first view
            // and filled in for your templates by src/lib/photos.ts. CacheFirst only stores
            // responses it can read, so the <img> tags ask for them with crossorigin.
            urlPattern: /^https:\/\/raw\.githubusercontent\.com\/yuhonas\/free-exercise-db\//,
            handler: 'CacheFirst',
            options: { cacheName: 'exercise-images', expiration: { maxEntries: 2000 }, cacheableResponse: { statuses: [200] }, matchOptions: { ignoreVary: true } }
          }
        ]
      }
    })
  ],
  define: {
    __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? '2.0.0'),
    __BUILD_TIME__: JSON.stringify(new Date().toISOString())
  },
  test: { environment: 'node', setupFiles: ['tests/setup.ts'] }
});
