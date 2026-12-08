import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

// GitHub Pages 주소: https://ss7977kimcal.github.io/planner/
// 개발 서버(npm run dev)는 '/', 빌드는 저장소 이름에 맞춘 '/planner/'. VITE_BASE 로 바꿀 수 있음
const REPO_BASE = '/planner/'

export default defineConfig(({ command, isPreview }) => {
  const base = process.env.VITE_BASE ?? (command === 'build' || isPreview ? REPO_BASE : '/')
  return {
    base,
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg', 'apple-touch-icon.png'],
        manifest: {
          name: '데일리 플래너',
          short_name: '플래너',
          description: '심플한 데일리 플래너',
          lang: 'ko',
          theme_color: '#F6F6F4',
          background_color: '#F6F6F4',
          display: 'standalone',
          orientation: 'portrait',
          start_url: base,
          scope: base,
          icons: [
            { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
            { src: 'pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,svg,png,json}'],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts',
                expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 365 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
          ],
        },
      }),
    ],
  }
})
