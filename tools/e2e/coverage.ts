import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import astV8ToIstanbul from 'ast-v8-to-istanbul';
import type { Page } from 'playwright-core';
import { parseAstAsync } from 'vite';

/**
 * WHAT THE SCENES RUN (docs/PROMPT26-LOG.md F4.8). The unit suite has no coverage of the mount (`Game2D`), of `testHooks` or of the labs — they are the part of the game that only the E2E scenes exercise — and until now nobody knew which of their lines a scene
 * reaches. `TROID_COVERAGE=<dir> npm run test:e2e -- --only=...` (the development server, not `--prod`: its modules are the sources, one script each, transformed but not bundled or minified) asks Chromium for the coverage of every script of every page a scene opens,
 * turns it into the lines of the original files through the source map that Vite puts at the end of each module, and writes the merged result to `<dir>/coverage-lines.json`: for each file of the repository, the lines that hold a statement and how many times they ran, summed over every page of every scene (a line count, not `istanbul`'s statement map: two runs of the development server do not always cut a module into the same statements, and maps cut differently cannot be added). `npm run coverage:e2e -- <dir>` prints it.
 *
 * It is a tool for a person to find what no scene checks, not a gate: a line that runs is not a line that was checked (docs/PROMPT25-LOG.md §4.16), and the scenes run slower with the profiler on.
 */
export const COVERAGE_DIR: string | undefined = process.env['TROID_COVERAGE'];

/**
 * What was found, by file and by line — kept as it was written the last time, when there was one (`<dir>/coverage-lines.json`): a run of a few scenes adds to what a run of the others found. The files are known by their path IN THE REPOSITORY
 * (`src/app/Game2D.ts`), not by where the repository was on the machine that ran the scenes: a copy of it (made so that the work could go on while the scenes ran) gives the same names.
 */
export interface LineCoverage {
  format: 'troid-line-coverage-1';
  /** file → line → how many times a statement that starts on that line ran. */
  files: Record<string, Record<string, number>>;
}
const FILE = COVERAGE_DIR ? join(COVERAGE_DIR, 'coverage-lines.json') : '';
const merged: LineCoverage = ((): LineCoverage => {
  if (COVERAGE_DIR && existsSync(FILE)) {
    try {
      const found = JSON.parse(readFileSync(FILE, 'utf8')) as LineCoverage;
      if (found.format === 'troid-line-coverage-1') return found;
    } catch {
      // a file that cannot be read is begun again
    }
  }
  return { format: 'troid-line-coverage-1', files: {} };
})();

/** Adds what one file of one page ran (istanbul's statements, as `ast-v8-to-istanbul` makes them) to the lines. */
function add(file: string, data: { statementMap: Record<string, { start: { line: number } }>; s: Record<string, number> }): void {
  const lines = (merged.files[file] ??= {});
  for (const [id, loc] of Object.entries(data.statementMap)) {
    const line = String(loc.start.line);
    lines[line] = (lines[line] ?? 0) + (data.s[id] ?? 0);
  }
}

/** The same page, from now on: what it has run until now is put with the rest, and the profiler is started again (a page that is loaded again forgets what the old document ran, and the scenes that save, reload and look again are the ones that exercise the most). */
function surviveNavigations(page: Page, origin: string): void {
  for (const name of ['reload', 'goto'] as const) {
    const original = page[name].bind(page) as (...args: unknown[]) => Promise<unknown>;
    (page as unknown as Record<string, unknown>)[name] = async (...args: unknown[]): Promise<unknown> => {
      await collectCoverage(page, origin);
      try {
        return await original(...args);
      } finally {
        await page.coverage.startJSCoverage({ resetOnNavigation: false }).catch(() => undefined);
      }
    };
  }
}

/** Called on every page right after it is made, before it is navigated: the profiler is on for everything the page loads. */
export async function startCoverage(page: Page, origin?: string): Promise<void> {
  if (!COVERAGE_DIR) return;
  await page.coverage.startJSCoverage({ resetOnNavigation: false });
  if (origin) surviveNavigations(page, origin);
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
      // (by the path in the repository: the folder the scenes ran in is not part of the name)
      for (const [file, data] of Object.entries(converted)) add(relativeToRepository(file), data as never);
    } catch (error) {
      console.warn(`  coverage: ${entry.url} could not be mapped (${(error as Error).message.slice(0, 120)})`);
    }
  }
}

const relativeToRepository = (file: string): string => (file.startsWith(process.cwd()) ? file.slice(process.cwd().length + 1) : file);

/** Writes what has been collected so far (called at the end of the run, and safe to call more than once). */
export function writeCoverage(): void {
  if (!COVERAGE_DIR) return;
  mkdirSync(COVERAGE_DIR, { recursive: true });
  writeFileSync(FILE, JSON.stringify(merged));
  console.log(`coverage: ${Object.keys(merged.files).length} files written to ${FILE}`);
}
