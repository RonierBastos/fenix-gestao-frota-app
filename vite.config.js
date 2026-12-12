import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  // GitHub Pages usa /fenix-gestao-frota-app/; a instalação local continua em /.
  base: process.env.GITHUB_PAGES === 'true' ? '/fenix-gestao-frota-app/' : '/',
  server: { host: '127.0.0.1', port: 5173 }
});
