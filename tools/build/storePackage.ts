import { rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';

/**
 * Files of `public/` that are notes for the people who work on the repository: the build copies `public/` next to the game, and the package for a store (`vite build --mode store`, docs/PROMPT26-LOG.md F4.10) leaves them out. A new
 * one is added here — and `npm run package:check` fails, naming the file, for any that is not.
 */
export const LEFT_OUT_OF_A_STORE: readonly string[] = ['art/README.txt'];

export function storePackage(): Plugin {
  let outDir = '';
  return {
    name: 'troid:store-package',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle: {
      order: 'post',
      handler() {
        for (const file of LEFT_OUT_OF_A_STORE) rmSync(join(outDir, file), { force: true });
      },
    },
  };
}
