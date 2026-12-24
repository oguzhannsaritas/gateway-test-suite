import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { panelPath } from './shared/panel-url.js';

// The .env file the API reads; a value set in the shell wins.
const env = loadEnv('development', process.cwd(), '');
const api = `http://127.0.0.1:${env.PORT || 5003}`;
const basePath = panelPath(env.PANEL_URL);

// Runs stay open for the whole test; the proxy must not time them out.
// xfwd tells the API who is really calling: it treats other computers differently.
const proxy = { [`${basePath}/api`]: { target: api, timeout: 0, proxyTimeout: 0, xfwd: true } };

export default defineConfig({
  base: `${basePath}/`,
  plugins: [react(), tailwindcss()],
  server: {
    host: env.VITE_HOST || '127.0.0.1',
    port: 5173,
    strictPort: true,
    // Vite refuses unknown host names; a tunnel to the panel is listed in .env.
    allowedHosts: (env.VITE_ALLOWED_HOSTS || '').split(',').map((host) => host.trim()).filter(Boolean),
    // Without this list the dev server hands out any project file without a login, server/data included.
    fs: { allow: ['index.html', 'src', 'shared', 'public', 'tokens.css', 'node_modules'] },
    proxy,
  },
  preview: {
    host: env.VITE_HOST || '127.0.0.1',
    port: 4173,
    strictPort: true,
    proxy,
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
