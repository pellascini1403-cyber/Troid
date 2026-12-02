import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import astV8ToIstanbul from 'ast-v8-to-istanbul';
import { createCoverageMap } from '@vitest/istanbul-lib-coverage';
import type { Page } from 'playwright-core';
import { parseAstAsync } from 'vite';

/**
 * WHAT THE SCENES RUN (docs/PROMPT26-LOG.md F4.8). The unit suite has no coverage of the mount (`Game2D`), of `testHooks` or of the labs — they are the part of the game that only the E2E scenes exercise — and until now nobody knew which of their lines a scene
 * reaches. `TROID_COVERAGE=<dir> npm run test:e2e -- --only=...` (the development server, not `--prod`: its modules are the sources, one script each, transformed but not bundled or minified) asks Chromium for the coverage of every script of every page a scene opens,
 * turns it into the lines of the original files through the source map that Vite puts at the end of each module, and writes the merged result to `<dir>/coverage-final.json` (the format `istanbul` reads). `npm run coverage:e2e -- <dir>` prints it.
 *
 * It is a tool for a person to find what no scene checks, not a gate: a line that runs is not a line that was checked (docs/PROMPT25-LOG.md §4.16), and the scenes run slower with the profiler on.
 */
export const COVERAGE_DIR: string | undefined = process.env['TROID_COVERAGE'];

const merged = createCoverageMap({});

/** Called on every page right after it is made, before it is navigated: the profiler is on for everything the page loads. */
export async function startCoverage(page: Page): Promise<void> {
  if (!COVERAGE_DIR) return;
  await page.coverage.startJSCoverage({ resetOnNavigation: false });
}

/** Called on a page right before it is closed: what it ran is added to the merged result. A page that cannot say (it crashed, it is gone) adds nothing. */
export async function collectCoverage(page: Page | undefined, origin: string): Promise<void> {
  if (!COVERAGE_DIR || !page) return;
  let entries: Awaited<ReturnType<Page['coverage']['stopJSCoverage']>>;
  try {
    entries = await page.coverage.stopJSCoverage();
  } catch {
    return;
  }
  for (const entry of entries) {
    if (!entry.url.startsWith(`${origin}/src/`) || !entry.source) continue;
    const pathname = new URL(entry.url).pathname;
    if (!pathname.endsWith('.ts')) continue; // (the images and styles the modules import are scripts too, to the browser)
    const code = entry.source;
    const found = /\/\/# sourceMappingURL=data:application\/json;(?:charset=utf-8;)?base64,([A-Za-z0-9+/=]+)\s*$/.exec(code);
    if (!found) continue;
    try {
      const sourceMap = JSON.parse(Buffer.from(found[1]!, 'base64').toString('utf8')) as Parameters<typeof astV8ToIstanbul>[0]['sourceMap'];
      const converted = await astV8ToIstanbul({ code, sourceMap, coverage: { url: pathToFileURL(join(process.cwd(), pathname)).href, functions: entry.functions }, ast: await parseAstAsync(code) });
      merged.merge(converted);
    } catch (error) {
      console.warn(`  coverage: ${entry.url} could not be mapped (${(error as Error).message.slice(0, 120)})`);
    }
  }
}

/** Writes what has been collected so far (called at the end of the run, and safe to call more than once). */
export function writeCoverage(): void {
  if (!COVERAGE_DIR) return;
  mkdirSync(COVERAGE_DIR, { recursive: true });
  const file = join(COVERAGE_DIR, 'coverage-final.json');
  writeFileSync(file, JSON.stringify(merged.toJSON()));
  console.log(`coverage: ${merged.files().length} files written to ${file}`);
}
