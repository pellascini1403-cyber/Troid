import { mkdirSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkPackage, pngSize, SIZE_LIMIT_BYTES, type Finding } from '../../../tools/build/checkPackage';
import { checkIcons, hashOf, HASH_FILE, ICONS, SOURCE } from '../../../tools/build/icons';

/**
 * THE CHECK OF THE PACKAGE FOR A STORE (docs/PROMPT26-LOG.md F4.10), against packages made for the purpose: one that is clean, and one for every way a package has of not being: a map, a note of the repository, a tool of development, a key,
 * a path of somebody's computer, an icon that is not there or has not the size it says. A check that has never been seen to fail says nothing when it passes.
 */
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const u32 = (n: number): Buffer => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
};
/** The header of a PNG of this size: all the check reads of one. */
const png = (w: number, h: number): Buffer => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), u32(13), Buffer.from('IHDR'), u32(w), u32(h), Buffer.alloc(5)]);

function make(files: Record<string, string | Buffer>): string {
  const dir = mkdtempSync(join(tmpdir(), 'troid-package-'));
  dirs.push(dir);
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), body);
  }
  return dir;
}

const CLEAN: Record<string, string | Buffer> = {
  'index.html': '<!doctype html><link rel="apple-touch-icon" href="./icons/apple.png"><script type="module" src="./assets/app.js"></script>',
  'manifest.webmanifest': JSON.stringify({ icons: [{ src: 'icons/a-192.png', sizes: '192x192', type: 'image/png' }, { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml' }] }),
  'THIRD_PARTY_NOTICES.txt': 'pixi.js 8 — MIT',
  'icon.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>',
  'icons/a-192.png': png(192, 192),
  'icons/apple.png': png(180, 180),
  'assets/app.js': 'console.log("a game")',
};
const failures = (dir: string, opts?: { allowMaps?: boolean }): string[] =>
  checkPackage(dir, opts)
    .findings.filter((f) => f.level === 'fail')
    .map((f) => `${f.file}: ${f.what}`);
const only = (found: string[], file: string): string[] => found.filter((f) => f.startsWith(`${file}:`));

describe('checkPackage: a package that is a game page and nothing else', () => {
  it('passes, and says what it holds', () => {
    const report = checkPackage(make(CLEAN));
    expect(report.findings).toEqual([]);
    expect(report.files).toBe(Object.keys(CLEAN).length);
    expect(report.byKind.get('images')!.files).toBe(2);
  });

  it('reads the size a PNG says it has from its header, and nothing from what is not a PNG', () => {
    const dir = make({ 'a.png': png(180, 120), 'b.png': 'not a png at all, but long enough to be read as one: 0123456789' });
    expect(pngSize(join(dir, 'a.png'))).toEqual({ width: 180, height: 120 });
    expect(pngSize(join(dir, 'b.png'))).toBeNull();
  });
});

describe('checkPackage: what must not be in a package', () => {
  it('a source map hands out the sources — unless the build is the development one, whose maps no page links', () => {
    const dir = make({ ...CLEAN, 'assets/app.js.map': '{"version":3}' });
    expect(failures(dir)).toEqual(['assets/app.js.map: a source map: it hands out the sources of the game']);
    expect(failures(dir, { allowMaps: true })).toEqual([]);
  });

  it('a script that links a map', () => {
    expect(failures(make({ ...CLEAN, 'assets/app.js': 'a();\n//# sourceMappingURL=app.js.map' }))).toEqual(['assets/app.js: links a source map']);
  });

  it('the chunks of the tools of development, and the globals only they define', () => {
    const found = failures(make({ ...CLEAN, 'assets/rigLab-Bx12ab_9.js': 'x', 'assets/vfxLab-Aa1.js': 'x', 'assets/devTools-C2.js': 'x', 'assets/testHooks-D3.js': 'x', 'assets/app.js': 'window.__troid = {}; window.__rigs = {}' }));
    expect(found.filter((f) => /chunk of the tools of development/.test(f)).map((f) => f.split(':')[0]).sort()).toEqual(['assets/devTools-C2.js', 'assets/rigLab-Bx12ab_9.js', 'assets/testHooks-D3.js', 'assets/vfxLab-Aa1.js']);
    expect(only(found, 'assets/app.js').join('\n')).toMatch(/__troid/);
    expect(only(found, 'assets/app.js').join('\n')).toMatch(/__rigs/);
  });

  it('a note of the repository, a file that is not a game page, a hidden file', () => {
    const found = failures(make({ ...CLEAN, 'art/README.txt': 'do not edit', 'CHANGELOG.md': '#', 'art/source.psd': 'x', '.DS_Store': 'x', 'notes.txt': 'x' }));
    expect(only(found, 'art/README.txt').length, 'a README is both a text that is not the notices and a document').toBe(2);
    expect(only(found, 'CHANGELOG.md').length).toBeGreaterThan(0);
    expect(only(found, 'art/source.psd')).toEqual(['art/source.psd: a file that a game page is not made of (.psd)']);
    expect(only(found, '.DS_Store').length).toBeGreaterThan(0);
    expect(only(found, 'notes.txt')).toEqual(['notes.txt: a text file that is not the legal notices (a note of the repository, left in public/)']);
  });

  it('keys, tokens and private keys, wherever they are (the legal notices included)', () => {
    // (built here from parts: this file is not a package and a scanner of the repository must not take it for one)
    const aws = `AKIA${'ABCDEFGHIJKLMNOP'}`;
    const gh = `ghp_${'a1B2c3D4e5'.repeat(4)}`;
    const key = `-----BEGIN RSA ${'PRIVATE'} KEY-----`;
    const found = failures(make({ ...CLEAN, 'assets/app.js': `const k = "${aws}"; const t = "${gh}";`, 'THIRD_PARTY_NOTICES.txt': key }));
    expect(only(found, 'assets/app.js').join('\n')).toMatch(/AWS access key/);
    expect(only(found, 'assets/app.js').join('\n')).toMatch(/GitHub token/);
    expect(only(found, 'THIRD_PARTY_NOTICES.txt').join('\n')).toMatch(/private key/);
  });

  it('a path of somebody\'s computer, the address of a local server, an e-mail address — but a third party\'s address in the legal notices is theirs to have written', () => {
    const home = `/home/${'alice'}/troid/src/app.ts`;
    const local = `http://${'localhost'}:5173/`;
    const mail = `${'dev'}@${'studio'}.io`;
    const found = failures(make({ ...CLEAN, 'assets/app.js': `log("${home}"); fetch("${local}"); contact("${mail}")`, 'THIRD_PARTY_NOTICES.txt': `Copyright (c) 2020 Someone <${mail}>` }));
    const text = only(found, 'assets/app.js').join('\n');
    expect(text).toMatch(/path of a developer's computer/);
    expect(text).toMatch(/address of a local server/);
    expect(text).toMatch(/e-mail address/);
    expect(only(found, 'THIRD_PARTY_NOTICES.txt'), 'the notices keep the copyright lines they are made of').toEqual([]);
  });
});

describe('checkPackage: everything it names is there', () => {
  it('the files the page needs: the page, the manifest and the notices', () => {
    const { 'index.html': _a, 'manifest.webmanifest': _b, 'THIRD_PARTY_NOTICES.txt': _c, ...rest } = CLEAN;
    expect(failures(make(rest)).filter((f) => /is missing from the package/.test(f)).map((f) => f.split(':')[0]).sort()).toEqual(['THIRD_PARTY_NOTICES.txt', 'index.html', 'manifest.webmanifest']);
  });

  it('the icons of the manifest: a PNG of 192 or 512 px, present, of the size it says', () => {
    const noPng = failures(make({ ...CLEAN, 'manifest.webmanifest': JSON.stringify({ icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml' }] }) }));
    expect(only(noPng, 'manifest.webmanifest').join('\n')).toMatch(/no PNG icon of 192 or 512/);
    const absent = failures(make({ ...CLEAN, 'icons/a-192.png': '' }));
    expect(absent.join('\n'), 'an empty file is not a 192 px PNG').toMatch(/icons\/a-192\.png: says 192x192 in the manifest and is not a PNG/);
    const wrong = failures(make({ ...CLEAN, 'icons/a-192.png': png(100, 100) }));
    expect(wrong.join('\n')).toMatch(/says 192x192 in the manifest and is 100x100/);
    const named = failures(make({ ...CLEAN, 'manifest.webmanifest': JSON.stringify({ icons: [{ src: 'icons/gone.png', sizes: '192x192', type: 'image/png' }] }) }));
    expect(named.join('\n')).toMatch(/names the icon icons\/gone\.png, which is not in the package/);
  });

  it('the icon of iOS: linked from the page, a PNG, 180 px', () => {
    const none = failures(make({ ...CLEAN, 'index.html': '<!doctype html><script type="module" src="./assets/app.js"></script>' }));
    expect(only(none, 'index.html').join('\n')).toMatch(/no apple-touch-icon/);
    const small = failures(make({ ...CLEAN, 'icons/apple.png': png(120, 120) }));
    expect(small.join('\n')).toMatch(/icons\/apple\.png: is 120x120; iOS asks for 180x180/);
  });

  it('what the page loads and links', () => {
    const found = failures(make({ ...CLEAN, 'index.html': '<link rel="apple-touch-icon" href="./icons/apple.png"><link rel="manifest" href="./nowhere.webmanifest"><script src="./assets/gone.js"></script>' }));
    expect(found.join('\n')).toMatch(/links \.\/nowhere\.webmanifest, which is not in the package/);
    expect(found.join('\n')).toMatch(/loads \.\/assets\/gone\.js, which is not in the package/);
  });

  it('every file the art and audio indexes point at (relative to the document that names it), and a warning for any that no index names', () => {
    const files = { ...CLEAN, 'art/index.json': JSON.stringify({ packs: [{ manifest: 'player/player.pack.json' }] }), 'art/player/player.pack.json': JSON.stringify({ frames: ['hero_0.png', 'hero_1.png'] }), 'art/player/hero_0.png': 'x', 'art/player/hero_1.png': 'x', 'audio/index.json': JSON.stringify({ sounds: { a: { variants: [{ opus: 'sfx/a.opus', mp3: 'sfx/a.mp3' }] } } }), 'audio/sfx/a.opus': 'x', 'audio/sfx/a.mp3': 'x' };
    expect(checkPackage(make(files)).findings).toEqual([]);
    const { 'art/player/hero_1.png': _gone, ...missing } = files;
    expect(failures(make(missing)).join('\n')).toMatch(/art\/player\/player\.pack\.json: names hero_1\.png, which is not in the package/);
    const orphan = checkPackage(make({ ...files, 'art/player/unused.png': 'x' })).findings;
    expect(orphan).toEqual<Finding[]>([{ level: 'warn', file: 'art/player/unused.png', what: 'is in art/ and no index names it (it travels for nothing)' }]);
  });

  it.skipIf(process.platform === 'win32')('a package over the size a store takes (a sparse file: it costs no disk)', () => {
    const dir = make(CLEAN);
    const big = join(dir, 'assets', 'huge.png');
    writeFileSync(big, '');
    truncateSync(big, SIZE_LIMIT_BYTES + 1);
    expect(failures(dir).join('\n')).toMatch(/the package is 190\.0 MB: over the 190 MB a store takes/);
  });
});

describe('the icons of the page (tools/build/icons.ts)', () => {
  const root = (extra: Record<string, string | Buffer> = {}): string => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>';
    const dir = make({ [SOURCE]: svg, ...Object.fromEntries(ICONS.map((i) => [i.file, png(i.size, i.size)])), ...extra });
    mkdirSync(dirname(join(dir, HASH_FILE)), { recursive: true });
    writeFileSync(join(dir, HASH_FILE), `${hashOf(dir)}\n`);
    return dir;
  };

  it('are four, of the sizes a phone asks for: 192, 512, a maskable 512 and the 180 of iOS', () => {
    expect(ICONS.map((i) => [i.file.replace('public/icons/', ''), i.size, i.variant])).toEqual([
      ['icon-192.png', 192, 'rounded'],
      ['icon-512.png', 512, 'rounded'],
      ['icon-maskable-512.png', 512, 'maskable'],
      ['apple-touch-icon.png', 180, 'bleed'],
    ]);
  });

  it('pass when they are all there, of their size, and made from the drawing that is in the repository', () => {
    expect(checkIcons(root())).toEqual([]);
  });

  it('say what is wrong: one missing, one of another size, and a drawing that changed after the icons were made', () => {
    expect(checkIcons(root({ 'public/icons/icon-192.png': png(100, 100) })).join('\n')).toMatch(/icon-192\.png must be 192x192 and is 100x100/);
    const stale = root();
    writeFileSync(join(stale, SOURCE), '<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>');
    expect(checkIcons(stale).join('\n')).toMatch(/is not the drawing the icons were made from/);
    const missing = root();
    rmSync(join(missing, 'public/icons/apple-touch-icon.png'));
    expect(checkIcons(missing)).toEqual(['public/icons/apple-touch-icon.png is missing']);
  });

  it('the ones in the repository are the ones the drawing makes (nobody edited the drawing and forgot the icons)', () => {
    expect(checkIcons(join(__dirname, '../../..'))).toEqual([]);
  });
});
