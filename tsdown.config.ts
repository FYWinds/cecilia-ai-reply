import { defineConfig } from 'tsdown';

// The main-process half. It runs first and empties `dist`; the Vite build then adds the page half and packs the zip.
export default defineConfig({
  entry: { main: 'src/main.ts' },
  outDir: 'dist',
  format: 'esm',
  platform: 'node',
  target: 'node24',
  clean: true,
  dts: false,
  // `electron` is Cecilia's own at run time; the SDK's `defineMainPlugin` is all that gets bundled.
  deps: { neverBundle: ['electron'], onlyBundle: ['@acidify/cecilia-plugin-sdk'] },
  // The prompts a new install starts out with.
  copy: [{ from: 'prompts/**', to: 'dist/prompts', flatten: false }],
  outExtensions: () => ({ js: '.mjs' }),
});
