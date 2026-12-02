import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@letele/playing-cards': path.resolve(
        __dirname,
        'node_modules/@letele/playing-cards/dist/index.esm.js'
      ),
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: './tests/setup.js',
  },
});
