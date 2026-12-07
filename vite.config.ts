/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  // Ports come from .env (see .env.example). The names have no VITE_ prefix
  // on purpose: only VITE_* values are put in the browser bundle, so these
  // stay on the server.
  const env = loadEnv(mode, process.cwd(), '')
  const port = Number(env.PORT) || 5173
  const previewPort = Number(env.PREVIEW_PORT) || 4173

  return {
    plugins: [react(), tailwindcss()],
    server: { port, strictPort: true },
    preview: { port: previewPort, strictPort: true },
    build: {
      target: 'es2022',
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('pdfjs-dist')) return 'pdfjs'
            if (id.includes('pdf-lib')) return 'pdf-lib'
          },
        },
      },
    },
    test: {
      include: ['tests/unit/**/*.test.ts'],
      environment: 'node',
    },
  }
})
