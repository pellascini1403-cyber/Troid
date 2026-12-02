import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, normalize, relative, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';

/**
 * THE PACKAGE THAT GOES TO A STORE, CHECKED (docs/PROMPT26-LOG.md F4.10): `npm run build:store` writes it to `dist-store/`; this reads what is in there and fails — naming the file — when it is not what a store should be handed:
 *
 *  - **only what a game page is made of**: an allowlist of extensions, and not one `.map`, `README` or document of the repository;
 *  - **no tools of development**: none of the lab, developer-panel or test-hook chunks, no `window.__troid` and no source-map link in any script;
 *  - **nothing that should not leave this machine**: no key, token or private key, no path of a developer's computer, no address of a local server and no e-mail address in any text of the package;
 *  - **everything it names is there**: the icons the manifest and the page name (with the size they say), the notices, and every file the art and audio indexes point at — and no file in `art/` or `audio/` that no index points at;
 *  - **a size a store takes**: reported by kind, with the largest files, and failing over the limit of the lightest store (the 200 MB at which the stores stop offering a download over a mobile connection, with a margin).
 *
 *   npm run package:check [-- <dir>]        (`dist-store` by default; `--allow-maps` for the development build, whose maps are not linked from any page)
 */
export interface Finding {
  level: 'fail' | 'warn';
  file: string;
  what: string;
}

/** What a game page is made of. Anything else in a package is somebody's leftover. */
export const ALLOWED_EXTENSIONS: ReadonlySet<string> = new Set(['.html', '.js', '.css', '.json', '.webmanifest', '.png', '.svg', '.mp3', '.opus', '.ogg', '.woff2', '.ico', '.txt']);
/** Of the `.txt` files only the legal notices travel. */
const ALLOWED_TEXT = new Set(['THIRD_PARTY_NOTICES.txt']);
/** The names of the chunks of the tools of development (the labs, the developer panel, the test hooks). */
const DEV_CHUNK = /(?:^|\/)(?:[a-zA-Z]*Lab|devTools|testHooks)-[A-Za-z0-9_-]+\.js$/;
/** Strings that only the tools of development contain. */
const DEV_MARKERS = ['__troid', '__rigs'];
/** Above this a store does not offer the download over a mobile connection (200 MB: both of them), with a margin. */
export const SIZE_LIMIT_BYTES = 190 * 1024 * 1024;
export const SIZE_WARN_BYTES = 100 * 1024 * 1024;

const TEXT_EXTENSIONS = new Set(['.html', '.js', '.css', '.json', '.webmanifest', '.svg', '.txt']);

interface Pattern {
  what: string;
  re: RegExp;
}
/** What must not be in a text of the package. (Written so that this file does not match itself: it is not part of a package.) */
const SECRETS: readonly Pattern[] = [
  { what: 'a private key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { what: 'an AWS access key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { what: 'a GitHub token', re: /\bgh[pousr]_[A-Za-z0-9]{30,}\b/ },
  { what: 'an API secret key', re: /\bsk-[A-Za-z0-9]{32,}\b/ },
  { what: 'a Slack token', re: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/ },
  { what: 'a Google API key', re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { what: 'a signed token (JWT)', re: /\beyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{10,}\./ },
];
const MACHINE: readonly Pattern[] = [
  { what: "a path of a developer's computer", re: /(?:\/home\/[a-z][\w.-]*\/|\/Users\/[A-Za-z][\w.-]*\/|[A-Za-z]:\\Users\\|\/root\/|\/tmp\/claude)/ },
  { what: 'the address of a local server', re: /(?:\blocalhost\b|\b127\.0\.0\.1\b|\b192\.168\.\d{1,3}\.\d{1,3}\b|\b10\.\d{1,3}\.\d{1,3}\.\d{1,3}:\d{2,5}\b)/ },
  { what: 'an e-mail address', re: /\b[A-Za-z0-9._%+-]+@(?!(?:example\.(?:com|org)|users\.noreply\.github\.com)\b)[A-Za-z0-9-]+\.[A-Za-z]{2,}\b/ },
];

export function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/** The width and height a PNG says it has (its header: a PNG that is not one says nothing). */
export function pngSize(path: string): { width: number; height: number } | null {
  const b = readFileSync(path);
  if (b.length < 24 || b.readUInt32BE(0) !== 0x89504e47 || b.readUInt32BE(12) !== 0x49484452) return null;
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
}

/** Every string of a JSON document that names a file of the package. */
function fileStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') {
    if (/\.(?:png|json|opus|mp3|ogg)$/.test(value) && !/^[a-z]+:/.test(value)) out.push(value);
  } else if (Array.isArray(value)) value.forEach((v) => fileStrings(v, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => fileStrings(v, out));
  return out;
}

export interface Report {
  findings: Finding[];
  files: number;
  bytes: number;
  byKind: Map<string, { files: number; bytes: number }>;
  largest: Array<{ file: string; bytes: number }>;
  scriptGzip: number;
}

export function checkPackage(dir: string, opts: { allowMaps?: boolean } = {}): Report {
  const findings: Finding[] = [];
  const add = (level: Finding['level'], file: string, what: string): void => void findings.push({ level, file, what });
  const all = walk(dir);
  const rel = (p: string): string => relative(dir, p).split(sep).join('/');
  const byKind = new Map<string, { files: number; bytes: number }>();
  let bytes = 0;
  let scriptGzip = 0;

  for (const file of all) {
    const name = rel(file);
    const size = statSync(file).size;
    bytes += size;
    const ext = extname(file).toLowerCase();
    const kind = ext === '.map' ? 'maps' : ext === '.png' ? 'images' : ext === '.mp3' || ext === '.opus' || ext === '.ogg' ? 'sound' : ext === '.js' ? 'scripts' : 'data and pages';
    const k = byKind.get(kind) ?? { files: 0, bytes: 0 };
    k.files++;
    k.bytes += size;
    byKind.set(kind, k);

    if (ext === '.map') {
      if (!opts.allowMaps) add('fail', name, 'a source map: it hands out the sources of the game');
      continue;
    }
    if (!ALLOWED_EXTENSIONS.has(ext)) add('fail', name, `a file that a game page is not made of (${ext || 'no extension'})`);
    else if (ext === '.txt' && !ALLOWED_TEXT.has(name)) add('fail', name, 'a text file that is not the legal notices (a note of the repository, left in public/)');
    if (/(?:^|\/)(?:README|CHANGELOG|LICENSE)(?:\.|$)/i.test(name) && name !== 'THIRD_PARTY_NOTICES.txt') add('fail', name, 'a document of the repository');
    if (/(?:^|\/)\./.test(name)) add('fail', name, 'a hidden file');

    if (ext === '.js') {
      const text = readFileSync(file, 'utf8');
      scriptGzip += gzipSync(text).length;
      if (DEV_CHUNK.test(name)) add('fail', name, 'a chunk of the tools of development (lab, developer panel or test hooks)');
      for (const marker of DEV_MARKERS) if (text.includes(marker)) add('fail', name, `contains "${marker}", which only the tools of development use`);
      if (!opts.allowMaps && /\/\/# sourceMappingURL=/.test(text)) add('fail', name, 'links a source map');
    }
    if (TEXT_EXTENSIONS.has(ext)) {
      const text = readFileSync(file, 'utf8');
      // (the legal notices carry the copyright lines of third parties, with the address their authors wrote in them: a secret or a path would still be found)
      for (const p of name === 'THIRD_PARTY_NOTICES.txt' ? [...SECRETS, ...MACHINE.filter((x) => x.what !== 'an e-mail address')] : [...SECRETS, ...MACHINE]) {
        const m = p.re.exec(text);
        if (m) add('fail', name, `contains ${p.what}: "${m[0].slice(0, 60)}"`);
      }
    }
  }

  // the page and what it names
  for (const required of ['index.html', 'manifest.webmanifest', 'THIRD_PARTY_NOTICES.txt']) if (!existsSync(join(dir, required))) add('fail', required, 'is missing from the package');
  const manifestPath = join(dir, 'manifest.webmanifest');
  if (existsSync(manifestPath)) {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { icons?: Array<{ src: string; sizes?: string; type?: string }> };
    const icons = manifest.icons ?? [];
    if (!icons.some((i) => i.type === 'image/png' && /^(?:192|512)x/.test(i.sizes ?? ''))) add('fail', 'manifest.webmanifest', 'has no PNG icon of 192 or 512 px (an installed page needs one)');
    for (const icon of icons) {
      const path = join(dir, icon.src);
      if (!existsSync(path)) {
        add('fail', 'manifest.webmanifest', `names the icon ${icon.src}, which is not in the package`);
        continue;
      }
      const m = /^(\d+)x(\d+)$/.exec(icon.sizes ?? '');
      if (m && icon.type === 'image/png') {
        const size = pngSize(path);
        if (!size || size.width !== Number(m[1]) || size.height !== Number(m[2])) add('fail', icon.src, `says ${icon.sizes} in the manifest and is ${size ? `${size.width}x${size.height}` : 'not a PNG'}`);
      }
    }
  }
  const indexPath = join(dir, 'index.html');
  if (existsSync(indexPath)) {
    const html = readFileSync(indexPath, 'utf8');
    const touch = /<link[^>]*rel="apple-touch-icon"[^>]*href="([^"]+)"/.exec(html);
    if (!touch) add('fail', 'index.html', 'has no apple-touch-icon (iOS would take a picture of the page for the icon of the home screen)');
    else {
      const path = join(dir, touch[1]!);
      const size = existsSync(path) ? pngSize(path) : null;
      if (!size) add('fail', 'index.html', `names the apple-touch-icon ${touch[1]}, which is not a PNG of the package`);
      else if (size.width !== 180 || size.height !== 180) add('fail', touch[1]!, `is ${size.width}x${size.height}; iOS asks for 180x180`);
    }
    for (const [, href] of html.matchAll(/<link[^>]*href="(\.\/[^"#?]+)"/g)) if (!existsSync(join(dir, href!))) add('fail', 'index.html', `links ${href}, which is not in the package`);
    for (const [, src] of html.matchAll(/<script[^>]*src="(\.\/[^"#?]+)"/g)) if (!existsSync(join(dir, src!))) add('fail', 'index.html', `loads ${src}, which is not in the package`);
  }

  // every file the indexes point at, and no file that none of them points at
  for (const folder of ['art', 'audio']) {
    const base = join(dir, folder);
    if (!existsSync(base)) continue;
    const referenced = new Set<string>();
    const jsons = walk(base).filter((f) => f.endsWith('.json'));
    for (const json of jsons) {
      referenced.add(normalize(json));
      let doc: unknown;
      try {
        doc = JSON.parse(readFileSync(json, 'utf8'));
      } catch {
        add('fail', rel(json), 'is not valid JSON');
        continue;
      }
      for (const s of fileStrings(doc)) {
        const target = normalize(join(dirname(json), s));
        referenced.add(target);
        if (!existsSync(target)) add('fail', rel(json), `names ${s}, which is not in the package`);
      }
    }
    for (const f of walk(base)) if (!referenced.has(normalize(f))) add('warn', rel(f), `is in ${folder}/ and no index names it (it travels for nothing)`);
  }

  if (bytes > SIZE_LIMIT_BYTES) add('fail', '.', `the package is ${(bytes / 1048576).toFixed(1)} MB: over the ${SIZE_LIMIT_BYTES / 1048576} MB a store takes`);
  else if (bytes > SIZE_WARN_BYTES) add('warn', '.', `the package is ${(bytes / 1048576).toFixed(1)} MB: past ${SIZE_WARN_BYTES / 1048576} MB`);

  const largest = all
    .map((f) => ({ file: rel(f), bytes: statSync(f).size }))
    .sort((a, b) => b.bytes - a.bytes)
    .slice(0, 5);
  return { findings, files: all.length, bytes, byKind, largest, scriptGzip };
}

const mb = (n: number): string => `${(n / 1048576).toFixed(2)} MB`;

function main(): void {
  const args = process.argv.slice(2);
  const dir = args.find((a) => !a.startsWith('--')) ?? 'dist-store';
  if (!existsSync(dir)) {
    console.error(`${dir} does not exist: run \`npm run build:store\` first`);
    process.exit(2);
  }
  const report = checkPackage(dir, { allowMaps: args.includes('--allow-maps') });
  console.log(`${dir}: ${report.files} files, ${mb(report.bytes)}`);
  for (const [kind, v] of [...report.byKind.entries()].sort((a, b) => b[1].bytes - a[1].bytes)) console.log(`  ${kind.padEnd(16)} ${String(v.files).padStart(4)} files  ${mb(v.bytes).padStart(10)}`);
  console.log(`  scripts, gzipped: ${(report.scriptGzip / 1024).toFixed(1)} KB`);
  console.log(`  largest: ${report.largest.map((l) => `${l.file} (${mb(l.bytes)})`).join(', ')}`);
  const fails = report.findings.filter((f) => f.level === 'fail');
  const warns = report.findings.filter((f) => f.level === 'warn');
  for (const f of warns) console.log(`  warning  ${f.file}: ${f.what}`);
  for (const f of fails) console.error(`  FAIL     ${f.file}: ${f.what}`);
  if (fails.length > 0) {
    console.error(`${fails.length} problem(s): this is not a package for a store`);
    process.exit(1);
  }
  console.log('the package is clean');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
