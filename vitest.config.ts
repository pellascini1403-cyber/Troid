import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  // the tests never read the art the build found: what they load, they are given
  define: { __TROID_ART_INDEX__: JSON.stringify(''), __TROID_AUDIO_INDEX__: JSON.stringify(''), __TROID_DEV_TOOLS__: true },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    // The simulation layer is DOM-free, so the default environment is plain
    // node. Files that need a DOM opt in with `// @vitest-environment happy-dom`.
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    reporters: ['default'],
    // Vitest's own default is five seconds, which is a limit for small unit tests; this suite also decodes images, builds worlds and walks every room. Measured (docs/PROMPT25-LOG.md, §4.2): of the tests that
    // rely on the default, the slowest takes 3.1 s on a quiet machine, and `worldAudio` took ≈ 5 s against its 5 s and failed three of the seven CIs it ran in. Fifteen seconds is ≥ 4.8 times the slowest of them; a hang still ends.
    // The heavy tests (a whole adventure, the art pipeline over the repository) have limits of their own, which this does not touch.
    testTimeout: 15_000,
    // `npm run coverage` (docs/PROMPT26-LOG.md F4.8): which lines of `src/` the suite runs — a tool to find what nothing checks, not a goal (no threshold: a suite made of scenes and of deterministic simulation says little through a percentage of lines).
    // `src/` as a whole is counted, files the suite never loads included: the mount (`Game2D`), the renderer and the labs show up at 0 % instead of not showing up.
    // (`npm run coverage` leaves out `tests/unit/tools/**`: they test the code of `tools/`, not of `src/`, and with the profiler on, the four that decode and hash the repository's images took 9, 21, 3 and 3 minutes — measured with other jobs running —, and one of them failed on its own limit.)
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text-summary', 'json-summary', 'html'],
      reportsDirectory: 'coverage',
    },
  },
});
