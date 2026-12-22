import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const api = `http://127.0.0.1:${process.env.PORT || 5003}`;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: process.env.VITE_HOST || '127.0.0.1',
    port: 5173,
    strictPort: true,
    // Runs stay open for the whole test; the proxy must not time them out.
    proxy: { '/api': { target: api, timeout: 0, proxyTimeout: 0 } },
  },
  preview: {
    host: process.env.VITE_HOST || '127.0.0.1',
    port: 4173,
    strictPort: true,
    proxy: { '/api': { target: api, timeout: 0, proxyTimeout: 0 } },
  },
  build: {
    // The API serves dist/ publicly; source maps would publish the whole source.
    sourcemap: false,
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom', 'react-dom/client', 'react-router-dom'],
          charts: ['recharts'],
          motion: ['framer-motion'],
          icons: ['lucide-react'],
          'ui-vendor': ['axios', 'sonner'],
        },
      },
    },
  },
});
