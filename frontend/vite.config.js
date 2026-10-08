import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 3000,
    proxy: {
      '/api': {
        target: 'http://localhost:5000',
        changeOrigin: true
      },
      '/ws': {
        target: 'ws://localhost:5000',
        ws: true,
        configure: (proxy) => {
          proxy.on('error', (err) => {
            // Gracefully handle benign client disconnects during HMR or tab reloads
            if (err.code === 'ECONNABORTED' || err.code === 'ECONNRESET') return;
            console.warn('[Vite WS Proxy]', err.message);
          });
        }
      }
    }
  }
});
