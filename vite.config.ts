import { defineConfig } from 'vite';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { pixiDiet } from './tools/build/pixiDiet';
import { storePackage } from './tools/build/storePackage';

/** The art the game ships is whatever the packer wrote to `public/art` (docs/ART-PIPELINE-2D.md, part C): no index, no art — and no art code is ever asked for. */
const artIndex = existsSync(fileURLToPath(new URL('./public/art/index.json', import.meta.url))) ? 'art/index.json' : '';

/** The sound the game ships is whatever `npm run audio:build` wrote to `public/audio` (docs/PROMPT18-LOG.md): no index, no sound files — and the game plays with none. */
const audioIndex = existsSync(fileURLToPath(new URL('./public/audio/index.json', import.meta.url))) ? 'audio/index.json' : '';

/** The game's own sources, as a module id writes the path. */
const SRC = fileURLToPath(new URL('./src/', import.meta.url)).replaceAll('\\', '/');

export default defineConfig(({ mode }) => {
  /**
   * The package that goes to a store (`npm run build:store`, docs/PROMPT26-LOG.md F4.10): no source maps, none of the tools of development (the labs, the developer panel, the test hooks and the addresses that open any room with any
   * ability: `__TROID_DEV_TOOLS__`) — the page is the game and nothing else — and it is written to `dist-store/`, so that `dist/` stays what the tests and the bench read. Every other build is the one the CI and the developers use.
   */
  const store = mode === 'store';
  return {
    // what the first frame does not carry of Pixi (docs/PROMPT25-LOG.md, P1-1): a production build only
    plugins: [pixiDiet(), ...(store ? [storePackage()] : [])],
    // Relative base: the same build runs from a web server, file:// and inside
    // a Capacitor (iOS / Android) WebView.
    base: './',
    define: { __TROID_ART_INDEX__: JSON.stringify(artIndex), __TROID_AUDIO_INDEX__: JSON.stringify(audioIndex), __TROID_DEV_TOOLS__: JSON.stringify(!store) },
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    server: {
      host: false, // use `npm run dev:lan` to test on a phone in the same network
      port: 5173,
    },
    optimizeDeps: {
      // Pre-bundle PixiJS so the dev server never re-optimises (and reloads) mid-session.
      include: ['pixi.js'],
    },
    build: {
      target: 'es2022',
      outDir: store ? 'dist-store' : 'dist',
      // The maps are made so that a bundle can be read byte by byte, and never LINKED from a page (`hidden`: no `sourceMappingURL` in the chunks): a copy of `dist/` put on a web server does not hand out the sources. The package for a store has none at all.
      sourcemap: store ? false : 'hidden',
      chunkSizeWarningLimit: 900,
      rolldownOptions: {
        output: {
          // Everything the first frame needs lives in ONE file (docs/PROMPT20-LOG.md): the game's own modules that the page imports statically. Left to itself the bundler cuts out of them a chunk for each module that
          // a lazy chunk (the menu, the overlays, the art…) also uses — three dozen files a cold start fetches, each with its own header and none compressed together: 9 KB gz more than the same code in one.
          codeSplitting: {
            groups: [{ name: 'app', tags: ['$initial'], test: (id: string) => id.replaceAll('\\', '/').startsWith(SRC), includeDependenciesRecursively: false }],
          },
        },
      },
    },
  };
});
