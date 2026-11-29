import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';

function pwaPrecachePlugin(): Plugin {
  return {
    name: 'divide-pwa-precache',
    apply: 'build',
    closeBundle() {
      const distDir = path.resolve(__dirname, 'dist');
      const swPath = path.join(distDir, 'sw.js');
      const assetsDir = path.join(distDir, 'assets');
      if (!fs.existsSync(swPath)) return;

      const assetFiles = fs.existsSync(assetsDir)
        ? fs.readdirSync(assetsDir).map((f) => `/assets/${f}`)
        : [];
      const version = `divide-shell-${Date.now()}`;
      let sw = fs.readFileSync(swPath, 'utf-8');
      sw = sw.replace('divide-shell-v1', version);
      sw = sw.replace('/*__PRECACHE_ASSETS__*/', assetFiles.map((f) => `'${f}'`).join(', '));
      fs.writeFileSync(swPath, sw, 'utf-8');
    },
  };
}

export default defineConfig({
  plugins: [react(), pwaPrecachePlugin()],
  server: {
    port: 5173,
    proxy: {
      '/api/transactions': {
        target: 'http://localhost:8081',
        changeOrigin: true,
      },
      '/api': {
        target: 'http://localhost:8080',
        changeOrigin: true,
      },
      '/health': {
        target: 'http://localhost:8080',
        changeOrigin: true,
      },
    },
  },
});
