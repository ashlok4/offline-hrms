import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// Frontend dev server: 127.0.0.1 only, fixed port, /api proxied to the local backend.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const webPort = Number(env.WEB_PORT || 5173);
  const apiPort = Number(env.API_PORT || 3001);
  return {
    root: 'client',
    envDir: '..',
    plugins: [react()],
    server: {
      host: '127.0.0.1',
      port: webPort,
      strictPort: true,
      proxy: { '/api': { target: `http://127.0.0.1:${apiPort}`, changeOrigin: false } },
    },
    preview: { host: '127.0.0.1', port: webPort, strictPort: true },
    build: { outDir: 'dist', emptyOutDir: true },
  };
});
