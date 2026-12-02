import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * WHAT THE SCENES RUN, read (docs/PROMPT26-LOG.md F4.8): the report of `TROID_COVERAGE=<dir> npm run test:e2e -- …` (`tools/e2e/coverage.ts`).
 *
 *   npm run coverage:e2e -- <dir>                       by area: the files the scenes loaded, their lines and how many ran, and the files of `src/` that no scene even loaded
 *   npm run coverage:e2e -- <dir> --files=src/app/Game2D.ts,src/render/Renderer2D.ts
 *                                                        and, for those files, every stretch of lines that no scene ran, with the text of its first line
 *   --root=<folder>                                      the repository the scenes ran in, when it is not this one (a copy of it, made so that the work could go on while the scenes ran)
 *
 * A line counts when it holds a statement; a line that ran is not a line that was checked, and a line that did not run is not a line that is wrong: the list is where to look, not a verdict.
 */
interface LineCoverage {
  format: 'troid-line-coverage-1';
  files: Record<string, Record<string, number>>;
}

const [dir, ...flags] = process.argv.slice(2);
if (!dir) {
  console.error('usage: tsx tools/e2e/coverageReport.ts <dir> [--files=a.ts,b.ts] [--root=<folder>]');
  process.exit(2);
}
const wanted = (flags.find((f) => f.startsWith('--files=')) ?? '').slice('--files='.length).split(',').filter(Boolean);
const root = (flags.find((f) => f.startsWith('--root=')) ?? '').slice('--root='.length) || process.cwd();
const data = JSON.parse(readFileSync(join(dir, 'coverage-lines.json'), 'utf8')) as LineCoverage;

/** line → ran?, for the lines that hold a statement. */
function lineMap(lines: Record<string, number>): Map<number, boolean> {
  return new Map(Object.entries(lines).map(([line, hits]) => [Number(line), hits > 0]));
}

const files = Object.entries(data.files)
  .map(([rel, lines]) => ({ rel, lines: lineMap(lines) }))
  .filter((f) => f.rel.startsWith('src/'));
const area = (rel: string): string => rel.split('/').slice(0, 2).join('/');
const byArea = new Map<string, { files: number; total: number; ran: number }>();
for (const f of files) {
  const a = byArea.get(area(f.rel)) ?? { files: 0, total: 0, ran: 0 };
  a.files++;
  a.total += f.lines.size;
  a.ran += [...f.lines.values()].filter(Boolean).length;
  byArea.set(area(f.rel), a);
}

function walk(d: string): string[] {
  return readdirSync(d).flatMap((n) => {
    const p = join(d, n);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [relative(root, p)] : [];
  });
}
const all = walk(join(root, 'src'));
const loaded = new Set(files.map((f) => f.rel));
const never = all.filter((f) => !loaded.has(f));
const pct = (a: number, b: number): string => (b === 0 ? '   —' : `${((100 * a) / b).toFixed(1).padStart(5)}%`);

console.log(`what the scenes ran: ${files.length} of the ${all.length} files of src/ were loaded\n`);
console.log('area'.padEnd(22) + 'files'.padStart(7) + 'lines'.padStart(8) + 'ran'.padStart(8) + '      %');
let totalLines = 0;
let totalRan = 0;
for (const [name, a] of [...byArea.entries()].sort()) {
  totalLines += a.total;
  totalRan += a.ran;
  console.log(name.padEnd(22) + String(a.files).padStart(7) + String(a.total).padStart(8) + String(a.ran).padStart(8) + pct(a.ran, a.total).padStart(8));
}
console.log('all of it'.padEnd(22) + String(files.length).padStart(7) + String(totalLines).padStart(8) + String(totalRan).padStart(8) + pct(totalRan, totalLines).padStart(8));
if (never.length > 0) console.log(`\nnot loaded by any scene (${never.length}): ${never.slice(0, 40).join(', ')}${never.length > 40 ? ', …' : ''}`);

for (const rel of wanted) {
  const f = files.find((x) => x.rel === rel);
  if (!f) {
    console.log(`\n${rel}: not loaded by any scene`);
    continue;
  }
  const ran = [...f.lines.values()].filter(Boolean).length;
  console.log(`\n${rel}: ${ran} of ${f.lines.size} lines ran (${pct(ran, f.lines.size).trim()})`);
  const text = readFileSync(join(root, rel), 'utf8').split('\n');
  const numbers = [...f.lines.keys()].sort((a, b) => a - b);
  let start = -1;
  let last = -1;
  const flush = (): void => {
    if (start < 0) return;
    const first = (text[start - 1] ?? '').trim().slice(0, 110);
    console.log(`  ${String(start).padStart(5)}${last === start ? '      ' : `–${String(last).padStart(4)}`}  ${first}`);
    start = -1;
  };
  for (const n of numbers) {
    if (f.lines.get(n)) {
      flush();
      continue;
    }
    if (start < 0) start = n;
    last = n;
  }
  flush();
}
