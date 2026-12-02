import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const backendUrl = process.env.VITE_BACKEND_URL || 'http://127.0.0.1:4000';

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    watch: {
      usePolling: true,
      interval: 800,
    },
    proxy: {
      // ONLY /api is proxied — strips /api prefix before forwarding to backend.
      '/api': {
        target: backendUrl,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
      // Proxy static uploads to backend server
      '/uploads': {
        target: backendUrl,
        changeOrigin: true,
      },
    },
  },
});
