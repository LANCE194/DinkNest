import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
// The API runs on :4000 in development. Same-origin proxy keeps tokens in headers and avoids CORS surprises.
const realtimeMode = process.env.VITE_REALTIME || (process.env.VERCEL === '1' ? 'false' : 'true');
const uploadMaxMb = process.env.VITE_UPLOAD_MAX_MB || (process.env.VERCEL === '1' ? '4' : '5');
const blobBackupUploads = process.env.VERCEL === '1';

export default defineConfig({
  define: {
    'import.meta.env.VITE_REALTIME': JSON.stringify(realtimeMode),
    'import.meta.env.VITE_UPLOAD_MAX_MB': JSON.stringify(uploadMaxMb),
    'import.meta.env.VITE_BLOB_BACKUPS': JSON.stringify(blobBackupUploads),
  },
  plugins: [react(), VitePWA({ registerType: 'autoUpdate', manifest: { name: 'DinkNest', short_name: 'DinkNest', description: 'Book. Play. Compete.', theme_color: '#F7EEF3', background_color: '#F7EEF3', display: 'standalone', start_url: '/', icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }] }, workbox: { navigateFallbackDenylist: [/^\/api/, /^\/ws/] } })],
  server: { port: 5173, proxy: { '/api': 'http://localhost:4000', '/ws': { target: 'ws://localhost:4000', ws: true } } },
  build: { sourcemap: false },
});
