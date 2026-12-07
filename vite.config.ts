import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      fs: { deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/.jarvis-token", "**/jarvis_env/**", "**/jarvis-python/memory/**"] },
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? { ignored: /.*/ } : {
        ignored: ['**/jarvis-python/**', '**/workspace/**', '**/test-server.log', '**/*.sqlite', '**/electron/**']
      },
    },
  };
});
