import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

const isTauri = Boolean(process.env.TAURI_ENV_PLATFORM);

export default defineConfig({
  plugins: [react(), viteSingleFile()],
  build: {
    target: 'es2022',
    assetsInlineLimit: 100_000_000,
    cssCodeSplit: false,
  },
  server: {
    port: 5173,
    // Never silently move to 5174: a different port is a different origin and
    // therefore a different IndexedDB vault.
    strictPort: true,
    // In the Tauri window the webview loads the dev URL itself; do not open a
    // browser tab in parallel.
    open: !isTauri,
    proxy: {
      '/api': {
        target: 'https://localhost:47813',
        secure: false,
        changeOrigin: true,
      },
    },
  },
});
