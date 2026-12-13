import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Dev server: port 5173 with API + Socket.IO proxied to the backend (5123).
// If your backend fell back to a different port, set SERVER_URL.
const serverUrl = process.env.SERVER_URL ?? 'http://localhost:5123'

export default defineConfig({
  plugins: [react()],
  base: './', // assets load relative to wherever the server serves the page
  // Pin PostCSS to an empty inline config. Without this, Vite searches parent
  // folders and (in this monorepo) picks up the desktop app's Tailwind
  // postcss.config.cjs at the repo root, which fails on the server because
  // tailwindcss isn't installed here. The student client uses plain CSS.
  css: {
    postcss: { plugins: [] }
  },
  build: {
    outDir: '../public',
    emptyOutDir: true
  },
  server: {
    port: 5173,
    proxy: {
      '/api': serverUrl,
      '/socket.io': { target: serverUrl, ws: true }
    }
  }
})
