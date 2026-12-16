import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { sri } from 'vite-plugin-sri3'

// Local-dev overrides (all optional). Defaults preserve the Docker Compose
// dev workflow: Vite proxies /api to the compose `api` service on port 5000
// and only accepts localhost-style Host headers. When running outside
// Compose -- e.g. `scripts/local-dev.sh` or a remote sandbox preview proxy
// -- set:
//
//   SENTRY_DEV_API_PROXY   full URL of the Flask API (default http://api:5000)
//   SENTRY_DEV_HOST        bind address for the dev server (e.g. 0.0.0.0)
//   SENTRY_DEV_ALLOWED_HOSTS
//                          comma-separated Host names to accept, or "true"
//                          to accept any Host header (preview proxies forward
//                          the public hostname in Host)
//   SENTRY_DEV_HMR_PROTOCOL     "ws" or "wss" for the HMR websocket
//   SENTRY_DEV_HMR_CLIENT_PORT  port the browser should connect to for HMR
//                          (e.g. 443 when the dev server sits behind an
//                          HTTPS reverse proxy / sandbox preview)
function allowedHostsFromEnv() {
  const raw = (process.env.SENTRY_DEV_ALLOWED_HOSTS || '').trim()
  if (!raw) return []
  if (raw === 'true' || raw === '*') return true
  return raw.split(',').map((h) => h.trim()).filter(Boolean)
}

function hmrFromEnv() {
  const protocol = (process.env.SENTRY_DEV_HMR_PROTOCOL || '').trim()
  const clientPort = (process.env.SENTRY_DEV_HMR_CLIENT_PORT || '').trim()
  if (!protocol && !clientPort) return undefined
  return {
    ...(protocol ? { protocol } : {}),
    ...(clientPort ? { clientPort: Number(clientPort) } : {}),
  }
}

export default defineConfig({
  // V-046: add Subresource Integrity (sha384) to every <script> and
  // stylesheet tag in the built index.html so a compromised CDN or
  // static host cannot swap the bundle without the browser noticing.
  // Only runs on build; dev server is unaffected.
  plugins: [react(), sri()],
  server: {
    port: 3000,
    ...(process.env.SENTRY_DEV_HOST ? { host: process.env.SENTRY_DEV_HOST } : {}),
    allowedHosts: allowedHostsFromEnv(),
    ...(hmrFromEnv() ? { hmr: hmrFromEnv() } : {}),
    proxy: {
      '/api': process.env.SENTRY_DEV_API_PROXY || 'http://api:5000'
    }
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/test/setup.js',
  }
})
