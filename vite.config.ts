import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  // Read PORT from .env so the dev proxy follows the API port.
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
  return {
    root: 'client',
    plugins: [react()],
    server: {
      port: Number(env.WEB_PORT ?? 5173),
      strictPort: true,
      proxy: { '/api': `http://localhost:${env.PORT ?? 3001}` },
    },
    build: { outDir: '../dist/client', emptyOutDir: true },
  };
});
