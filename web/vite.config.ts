import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

interface NodeFsLike {
  existsSync(p: string): boolean
  readdirSync(p: string): string[]
  rmSync(p: string, opts: { force: boolean }): void
}

interface NodePathLike {
  resolve(...parts: string[]): string
  join(...parts: string[]): string
}

function pruneLocalSeedFromDist(): Plugin {
  let outDir = 'dist'
  return {
    name: 'prune-local-seed-from-dist',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir
    },
    async closeBundle() {
      const fsId: string = 'node:fs'
      const pathId: string = 'node:path'
      const fs = (await import(/* @vite-ignore */ fsId)) as NodeFsLike
      const path = (await import(/* @vite-ignore */ pathId)) as NodePathLike
      const dataDir = path.resolve(outDir, 'data')
      if (!fs.existsSync(dataDir)) return
      for (const entry of fs.readdirSync(dataDir)) {
        if (entry === 'manifest.json' || /^predictions_.*\.json$/.test(entry)) {
          fs.rmSync(path.join(dataDir, entry), { force: true })
        }
      }
    },
  }
}

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, '.', '')
  const shouldPrune =
    command === 'build' &&
    (env.VITE_PRUNE_LOCAL_DATA === '1' || env.VITE_PRUNE_LOCAL_DATA === 'true')
  const basePath = env.VITE_BASE_PATH || '/'
  const pwaPlugin = VitePWA({
    registerType: 'prompt',
    filename: 'OneSignalSDKWorker.js',
    includeAssets: [
      'icons/apple-touch-icon.png',
      'icons/pwa-192x192.png',
      'icons/pwa-512x512.png',
      'icons/pwa-maskable-512x512.png',
      'og-image.png',
    ],
    manifest: {
      name: 'ApexGrid',
      short_name: 'ApexGrid',
      description:
        'Zero-leakage Formula 1 Monte Carlo race predictions, circuit telemetry, walk-forward model evaluations, and championship standings.',
      start_url: basePath,
      scope: basePath,
      display: 'standalone',
      orientation: 'any',
      background_color: '#000000',
      theme_color: '#000000',
      categories: ['sports', 'analytics'],
      icons: [
        {
          src: 'icons/pwa-192x192.png',
          sizes: '192x192',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: 'icons/pwa-512x512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: 'icons/pwa-maskable-512x512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable',
        },
      ],
    },
    workbox: {
      importScripts: ['https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js'],
      globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
      navigateFallback: 'index.html',
      navigateFallbackDenylist: [/^\/api\//, /^\/data\//],
      cleanupOutdatedCaches: true,
      runtimeCaching: [
        {
          urlPattern: /\/data\/(?:predictions|circuits|season)_\d{4}(?:_index)?\.json\?(?:.*&)?v=[^&]+/i,
          handler: 'CacheFirst',
          options: {
            cacheName: 'apexgrid-data-history-cache',
            expiration: {
              maxEntries: 180,
              maxAgeSeconds: 60 * 60 * 24 * 365,
            },
            cacheableResponse: {
              statuses: [0, 200],
            },
          },
        },
        {
          urlPattern: /\/data\/.*\.json(\?.*)?$/i,
          handler: 'NetworkFirst',
          options: {
            cacheName: 'apexgrid-data-cache',
            networkTimeoutSeconds: 4,
            expiration: {
              maxEntries: 120,
              maxAgeSeconds: 60 * 60 * 24 * 30,
            },
            cacheableResponse: {
              statuses: [0, 200],
            },
          },
        },
        {
          urlPattern: /^https:\/\/fonts\.(?:googleapis|gstatic)\.com\/.*/i,
          handler: 'StaleWhileRevalidate',
          options: {
            cacheName: 'apexgrid-fonts-cache',
            expiration: {
              maxEntries: 20,
              maxAgeSeconds: 60 * 60 * 24 * 365,
            },
            cacheableResponse: {
              statuses: [0, 200],
            },
          },
        },
      ],
    },
  })

  return {
    base: basePath,
    plugins: shouldPrune ? [react(), pwaPlugin, pruneLocalSeedFromDist()] : [react(), pwaPlugin],
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: 'http://localhost:8000',
          changeOrigin: true,
        },
      },
    },
  }
})
