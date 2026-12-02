import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { pngSize } from './checkPackage';

/**
 * THE ICONS TO INSTALL THE GAME WITH (docs/PROMPT26-LOG.md F4.10; docs/PROMPT25-LOG.md P2-13). A phone that adds the web version to its home screen reads PNG icons from the manifest (192 and 512 px, and a MASKABLE one that Android
 * crops to a circle, a square or a squircle) and, on iOS, an `apple-touch-icon` of 180 px — without one it takes a picture of the page. They are all made from ONE drawing, `public/icon.svg`, by the browser that is already a tool of the
 * project: when the brand's icon replaces the drawing, `npm run icons:build` makes the four again. `npm run icons:check` (part of `npm run build`) fails when one is missing or has not the size it must, and when the drawing changed and the icons did not.
 *
 *  - `icon-192.png`, `icon-512.png`   the drawing as it is, with its rounded corners (purpose `any`);
 *  - `icon-maskable-512.png`          the drawing at 70 % on a full square of its own colour (the safe zone of a maskable icon is the inner 80 %: what the crop takes away is the colour of the background);
 *  - `apple-touch-icon.png`           the drawing over a full square (iOS puts its own corners on it: transparent ones would come out black).
 */
export const SOURCE = 'public/icon.svg';
export const HASH_FILE = 'tools/build/icons.hash';
export const BACKGROUND = '#0b0d10';

export interface IconSpec {
  file: string;
  size: number;
  variant: 'rounded' | 'maskable' | 'bleed';
}
export const ICONS: readonly IconSpec[] = [
  { file: 'public/icons/icon-192.png', size: 192, variant: 'rounded' },
  { file: 'public/icons/icon-512.png', size: 512, variant: 'rounded' },
  { file: 'public/icons/icon-maskable-512.png', size: 512, variant: 'maskable' },
  { file: 'public/icons/apple-touch-icon.png', size: 180, variant: 'bleed' },
];

export const hashOf = (root: string): string => createHash('sha256').update(readFileSync(join(root, SOURCE))).digest('hex');

/** What is wrong with the icons on disk, in words (empty when they are as they must be). */
export function checkIcons(root: string): string[] {
  const problems: string[] = [];
  for (const icon of ICONS) {
    const path = join(root, icon.file);
    if (!existsSync(path)) {
      problems.push(`${icon.file} is missing`);
      continue;
    }
    const size = pngSize(path);
    if (!size || size.width !== icon.size || size.height !== icon.size) problems.push(`${icon.file} must be ${icon.size}x${icon.size} and is ${size ? `${size.width}x${size.height}` : 'not a PNG'}`);
  }
  const recorded = existsSync(join(root, HASH_FILE)) ? readFileSync(join(root, HASH_FILE), 'utf8').trim() : '';
  if (recorded !== hashOf(root)) problems.push(`${SOURCE} is not the drawing the icons were made from: run \`npm run icons:build\``);
  return problems;
}

function page(spec: IconSpec, svg: string): string {
  const src = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
  const inner = spec.variant === 'maskable' ? Math.round(spec.size * 0.7) : spec.size;
  const bg = spec.variant === 'rounded' ? 'transparent' : BACKGROUND;
  return `<!doctype html><body style="margin:0;width:${spec.size}px;height:${spec.size}px;background:${bg};display:grid;place-items:center"><img src="${src}" width="${inner}" height="${inner}" style="display:block"></body>`;
}

export async function buildIcons(root: string): Promise<void> {
  const svg = readFileSync(join(root, SOURCE), 'utf8');
  const executablePath = process.env['TROID_CHROMIUM'] ?? (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
  const browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}), args: ['--no-sandbox'] });
  try {
    for (const icon of ICONS) {
      const context = await browser.newContext({ viewport: { width: icon.size, height: icon.size }, deviceScaleFactor: 1 });
      const p = await context.newPage();
      await p.setContent(page(icon, svg));
      await p.waitForFunction('document.images[0].complete');
      const png = await p.screenshot({ type: 'png', omitBackground: icon.variant === 'rounded', clip: { x: 0, y: 0, width: icon.size, height: icon.size } });
      mkdirSync(dirname(join(root, icon.file)), { recursive: true });
      writeFileSync(join(root, icon.file), png);
      await context.close();
      console.log(`icons: ${icon.file} (${icon.size}x${icon.size}, ${icon.variant})`);
    }
  } finally {
    await browser.close();
  }
  writeFileSync(join(root, HASH_FILE), `${hashOf(root)}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const root = process.cwd();
  if (process.argv.includes('--check')) {
    const problems = checkIcons(root);
    for (const p of problems) console.error(`icons: ${p}`);
    if (problems.length > 0) process.exit(1);
    console.log(`icons: ${ICONS.length} icons, made from the current ${SOURCE}`);
  } else {
    await buildIcons(root);
  }
}
