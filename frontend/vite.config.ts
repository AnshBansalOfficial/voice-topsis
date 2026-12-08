import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// API runs on 127.0.0.1:8791 (backend/run.sh); the browser only talks to /api via this proxy
export default defineConfig({
  plugins: [react()],
  server: { host: '127.0.0.1', port: 5175, proxy: { '/api': 'http://127.0.0.1:8791' } },
})
