import { ceciliaPlugin } from '@acidify/cecilia-plugin-sdk/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [ceciliaPlugin({ entry: 'src/renderer.tsx', zip: true })],
  build: {
    outDir: 'dist',
    // `main.mjs` from tsdown is already there.
    emptyOutDir: false,
  },
});
