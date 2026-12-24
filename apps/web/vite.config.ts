import { defineConfig } from 'vite';
import { createAtlasPlugin } from './vite/atlas.ts';
import { createEarlyBootPlugin } from './vite/early-boot.ts';
import { createHeadersPlugin } from './vite/headers.ts';

const MAP_FILE = /\.nmap$/;

export default defineConfig({
  plugins: [createEarlyBootPlugin(), createHeadersPlugin(), createAtlasPlugin()],
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    modulePreload: { polyfill: false },
    // The boot script fetches the map by its URL, so even a tiny map must never be inlined as a data URL.
    assetsInlineLimit: 0,
    rolldownOptions: {
      // The atlas pages take nearly all of every build by design, so the slow-plugin warning would fire on each one.
      checks: { bundlerTimings: false },
      output: {
        assetFileNames: ({ names }) =>
          names.some((name) => MAP_FILE.test(name)) ? 'assets/maps/[name]-[hash][extname]' : 'assets/[name]-[hash][extname]',
        // A chunk of its own for size-limit. The map and place scenes and the Town skin stay out, keeping its bytes down and
        // joining their views' lazy chunks (M8.3, M3.1). [\\/] matches Windows paths too.
        codeSplitting: {
          groups: [{ name: 'render-gl', test: /[\\/]packages[\\/]render-gl[\\/](?!src[\\/](?:map|place|town))/ }],
        },
      },
    },
  },
});
