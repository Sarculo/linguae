import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const isTauriBuild =
  Boolean(process.env.TAURI_ENV_PLATFORM) || process.env.VITE_DISABLE_PWA === 'true';

const TAURI_SELF_DESTRUCT_SW = `self.addEventListener('install', () => {
  self.skipWaiting();
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
      await self.registration.unregister();
      const clients = await self.clients.matchAll({ type: 'window' });
      for (const client of clients) {
        client.navigate(client.url);
      }
    })(),
  );
});
`;

function tauriServiceWorkerCleanupPlugin(): Plugin {
  return {
    name: 'linguae-tauri-sw-cleanup',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: TAURI_SELF_DESTRUCT_SW,
      });
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    ...(isTauriBuild
      ? [tauriServiceWorkerCleanupPlugin()]
      : [
          VitePWA({
            registerType: 'autoUpdate',
            includeAssets: ['icon.svg', 'apple-touch-icon.png'],
            manifest: {
              name: 'Linguae',
              short_name: 'Linguae',
              description: 'Manual, fast, local-first language-learning notebook',
              theme_color: '#2c5e4f',
              background_color: '#faf9f6',
              display: 'standalone',
              start_url: '/',
              icons: [
                {
                  src: 'icon-192.png',
                  sizes: '192x192',
                  type: 'image/png',
                },
                {
                  src: 'icon-512.png',
                  sizes: '512x512',
                  type: 'image/png',
                },
                {
                  src: 'icon-512.png',
                  sizes: '512x512',
                  type: 'image/png',
                  purpose: 'maskable',
                },
              ],
            },
            workbox: {
              globPatterns: ['**/*.{js,css,html,ico,png,svg,webmanifest}'],
            },
          }),
        ]),
  ],
  test: {
    environment: 'node',
    include: ['tests/**/*.test.{ts,tsx}'],
  },
});
