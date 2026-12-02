import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

/**
 * Enforces the layering described in docs/ARCHITECTURE-2D.md §2 and docs/MIGRATION-2D.md §6.
 *
 *  - "sim" files (pure TypeScript) never touch pixi.js / the DOM / wall-clock time / Math.random
 *    and never import view or platform modules.
 *  - "view" files may use anything (except what is forbidden repository-wide: three.js was retired in S4).
 *  - `content/` (concrete game data) is injected into the simulation, never imported by it.
 *  - `presentation/` (the sim → view vocabulary) and `i18n/` only depend on `core/`.
 *  - `ui/` (the DOM HUD) never touches the renderer, and the renderer never touches `ui/`.
 */

const SRC = resolve(__dirname, '../../src');

/** Modules that are pure by default. */
const PURE_MODULES = new Set([
  'core', 'presentation', 'gameplay', 'player', 'combat', 'abilities', 'enemies', 'bosses', 'interaction', 'world', 'progression',
  'save', 'i18n', 'input', 'camera', 'content', 'platform',
]);
/** Modules that are view / platform by default. */
const VIEW_MODULES = new Set(['render', 'vfx', 'ui', 'audio', 'assets', 'debug', 'app', 'rigs']);

/** Files inside otherwise-pure modules that belong to the view / platform layer. */
function isViewFile(rel: string): boolean {
  const parts = rel.split('/');
  const base = parts[parts.length - 1] ?? '';
  return (
    parts.includes('view') ||
    /(Visual|View)\.ts$/.test(base) ||
    rel.startsWith('input/sources/') ||
    rel === 'input/InputManager.ts'
  );
}

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (p.endsWith('.ts') || p.endsWith('.tsx')) out.push(p);
  }
  return out;
}

function stripComments(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

interface SourceFile {
  rel: string; // posix path relative to src
  module: string;
  layer: 'pure' | 'view';
  code: string;
  imports: string[]; // resolved: 'three' | '<module>/<rest>'
}

function resolveImport(fromRel: string, spec: string): string {
  if (spec.startsWith('@/')) return spec.slice(2);
  if (spec.startsWith('.')) {
    const abs = resolve(SRC, dirname(fromRel), spec);
    return relative(SRC, abs).split(sep).join('/');
  }
  return spec; // bare package
}

function load(): SourceFile[] {
  return walk(SRC).map((abs) => {
    const rel = relative(SRC, abs).split(sep).join('/');
    const module = rel.split('/')[0] ?? '';
    const code = stripComments(readFileSync(abs, 'utf8'));
    const imports: string[] = [];
    const re = /(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g;
    for (let m = re.exec(code); m; m = re.exec(code)) imports.push(resolveImport(rel, m[1] as string));
    const layer: SourceFile['layer'] =
      VIEW_MODULES.has(module) || isViewFile(rel) ? 'view' : 'pure';
    return { rel, module, layer, code, imports };
  });
}

const files = load();
const pure = files.filter((f) => f.layer === 'pure');

describe('architecture: layering', () => {
  it('every top-level folder in src/ is a known module', () => {
    const known = new Set([...PURE_MODULES, ...VIEW_MODULES]);
    const unknown = [...new Set(files.map((f) => f.module))].filter((m) => !known.has(m) && !m.endsWith('.ts'));
    expect(unknown, `Unknown module folders: declare them in tests/unit/architecture.test.ts and docs/ARCHITECTURE.md`).toEqual([]);
  });

  it('three.js is retired: nothing in src/ imports it', () => {
    const offenders = files.flatMap((f) => f.imports.filter((i) => i === 'three' || i.startsWith('three/')).map((i) => `${f.rel} → ${i}`));
    expect(offenders).toEqual([]);
  });

  it('pure (simulation) files never import pixi.js or view modules', () => {
    const offenders = pure.flatMap((f) =>
      f.imports
        .filter((i) => i === 'pixi.js' || i.startsWith('pixi.js/') || i.startsWith('@pixi/') || VIEW_MODULES.has(i.split('/')[0] ?? ''))
        .map((i) => `${f.rel} → ${i}`),
    );
    expect(offenders).toEqual([]);
  });

  it('platform/ (the ports of the store, the ads, the consent and the cloud: docs/MOBILE-READINESS.md) only imports save/ — it is pure, and the game does not depend on any integration', () => {
    const offenders = pure
      .filter((f) => f.module === 'platform')
      .flatMap((f) => f.imports.filter((i) => !i.startsWith('platform/') && !i.startsWith('save/')).map((i) => `${f.rel} → ${i}`));
    expect(offenders).toEqual([]);
  });

  it('nothing outside platform/ is built on it yet: no adapter is bound and no module of the game asks for a store (docs/PROMPT26-LOG.md F5)', () => {
    const users = files.filter((f) => f.module !== 'platform' && f.imports.some((i) => i.startsWith('platform/'))).map((f) => f.rel);
    expect(users).toEqual([]);
  });

  it('presentation/ and i18n/ only import core/ (they are the vocabulary shared by both layers)', () => {
    const offenders = files
      .filter((f) => f.module === 'presentation' || f.module === 'i18n')
      .flatMap((f) =>
        f.imports
          .filter((i) => {
            const mod = i.split('/')[0] ?? '';
            return (PURE_MODULES.has(mod) || VIEW_MODULES.has(mod)) && mod !== 'core' && mod !== f.module;
          })
          .map((i) => `${f.rel} → ${i}`),
      );
    expect(offenders).toEqual([]);
  });

  it('ui/ never imports pixi.js or render/, and render/, vfx/ and assets/ never import ui/', () => {
    const offenders = [
      ...files.filter((f) => f.module === 'ui').flatMap((f) => f.imports.filter((i) => i === 'pixi.js' || i.startsWith('pixi.js/') || i.startsWith('render/')).map((i) => `${f.rel} → ${i}`)),
      ...files.filter((f) => ['render', 'vfx', 'assets'].includes(f.module)).flatMap((f) => f.imports.filter((i) => i.startsWith('ui/')).map((i) => `${f.rel} → ${i}`)),
    ];
    expect(offenders).toEqual([]);
  });

  it('pure files never import view files of their own module (…Visual.ts, …View.ts, view/, input sources)', () => {
    const offenders = pure.flatMap((f) =>
      f.imports.filter((i) => PURE_MODULES.has(i.split('/')[0] ?? '') && isViewFile(`${i}.ts`)).map((i) => `${f.rel} → ${i}`),
    );
    expect(offenders).toEqual([]);
  });

  it('core imports nothing from other project modules', () => {
    const offenders = files
      .filter((f) => f.module === 'core')
      .flatMap((f) => f.imports.filter((i) => !i.startsWith('three') && i.split('/')[0] !== 'core' && !i.startsWith('node:') && /^[a-z]+\//.test(i) && (PURE_MODULES.has(i.split('/')[0] ?? '') || VIEW_MODULES.has(i.split('/')[0] ?? ''))).map((i) => `${f.rel} → ${i}`));
    expect(offenders).toEqual([]);
  });

  it('the simulation never asks the engine for a transcendental function (docs/PROMPT22-LOG.md §5): Math.sin, cos, atan2, hypot, pow, exp, log… are the engine\'s to compute, and engines differ in the last bit — it uses core/dmath.ts', () => {
    // (the simulation proper: what changes the world. The camera, the placeholder poses, the effects, the audio and the interface read the world and keep the engine's own functions; `core/math.ts` holds the helpers of the camera — damp, easing — which the simulation does not use.)
    const SIMULATION = new Set(['gameplay', 'player', 'combat', 'abilities', 'enemies', 'bosses', 'interaction', 'world', 'progression']);
    const free = /\bMath\.(sin|cos|tan|asin|acos|atan|atan2|sinh|cosh|tanh|asinh|acosh|atanh|exp|expm1|log|log1p|log2|log10|pow|cbrt|hypot)\s*\(|[\w)\]]\s*\*\*\s*[\w(.]/;
    const offenders = pure
      .filter((f) => (SIMULATION.has(f.module) || (f.module === 'core' && f.rel !== 'core/math.ts')) && f.rel !== 'core/dmath.ts')
      .filter((f) => free.test(f.code))
      .map((f) => `${f.rel}: ${f.code.match(free)?.[0]}`);
    expect(offenders).toEqual([]);
    // and the helpers it is to use are there
    expect(files.some((f) => f.rel === 'core/dmath.ts')).toBe(true);
  });

  it('only app/ and content/ itself import content/ (game data is injected into the simulation)', () => {
    const offenders = files
      .filter((f) => f.module !== 'app' && f.module !== 'content')
      .flatMap((f) => f.imports.filter((i) => i.split('/')[0] === 'content').map((i) => `${f.rel} → ${i}`));
    expect(offenders).toEqual([]);
  });
});

describe('architecture: the picture never reaches the simulation (docs/ART-PIPELINE-2D.md §A.7)', () => {
  /**
   * The hero has four boxes — what is SEEN, what COLLIDES, what is HURT, what HITS — and only the first is the picture's. The simulation takes from `presentation/` its
   * VOCABULARY (the states, the anchor names, the view state it writes) and nothing that knows a picture: no anchors resolved from frames, no sprite set, no manifest,
   * no rectangle of a frame. So a picture can be bigger, smaller, wider in one frame than in the next or replaced altogether, and nothing the hero collides with, is hurt by or hits
   * changes by a hair.
   */
  const SIMULATION = new Set(['player', 'combat', 'gameplay', 'world', 'enemies', 'abilities', 'interaction', 'progression']);
  const VOCABULARY = new Set(['vocabulary', 'actorViewState']);

  it('the simulation imports from presentation/ only its vocabulary (states, anchor names, the view state it writes)', () => {
    const offenders = pure
      .filter((f) => SIMULATION.has(f.module))
      .flatMap((f) => f.imports.filter((i) => i.startsWith('presentation/') && !VOCABULARY.has(i.slice('presentation/'.length))).map((i) => `${f.rel} → ${i}`));
    expect(offenders).toEqual([]);
  });

  it('nor does it import anything of the picture\'s own: the renderer, the asset loaders, the art library, the sprite sets', () => {
    const PICTURE = ['render/', 'assets/', 'vfx/', 'content/sprites', 'content/placeholders', 'content/visuals'];
    const offenders = files
      .filter((f) => SIMULATION.has(f.module))
      .flatMap((f) => f.imports.filter((i) => PICTURE.some((p) => i.startsWith(p))).map((i) => `${f.rel} → ${i}`));
    expect(offenders).toEqual([]);
  });

  it('the guard has teeth: the modules that DO know a picture exist, and the simulation list names real folders', () => {
    const modules = new Set(files.map((f) => f.module));
    for (const m of SIMULATION) expect(modules.has(m), m).toBe(true);
    for (const picture of ['presentation/pictureBounds.ts', 'presentation/anchors.ts', 'presentation/SpriteSetDefinition.ts', 'render/ActorSprite.ts']) {
      expect(files.some((f) => f.rel === picture), picture).toBe(true);
    }
  });
});

describe('architecture: the player\'s settings never reach the simulation (docs/PROMPT14-LOG.md)', () => {
  /**
   * What the player chooses in the settings — the volume, the quality profile, the keys, the touch layout, fewer flashes, no camera shake, the size of the interface, the language — is applied by the
   * PAGE, to the views and to the input, and is saved. The simulation never reads any of it: so no setting can change what the hero collides with, what hits them, how much a blow does or when a
   * bottle is ready — whatever the player picks, the same inputs give the same game (the combat, the AI and the timers are the same bit for bit).
   */
  const SIMULATION = new Set(['player', 'combat', 'gameplay', 'world', 'enemies', 'abilities', 'interaction', 'progression', 'core', 'camera']);
  const SETTINGS = /^save\/(Settings|index)/;

  it('no simulation module imports the settings (their data, their store, or the save index that exports them)', () => {
    const offenders = files
      .filter((f) => SIMULATION.has(f.module))
      .flatMap((f) => f.imports.filter((i) => SETTINGS.test(i)).map((i) => `${f.rel} → ${i}`));
    expect(offenders).toEqual([]);
  });

  it('nor does it name one of the choices: no accessibility flag, no volume, no quality profile, no key map', () => {
    const NAMES = /\b(reduceFlashes|reduceShake|hudScale|AccessibilitySettings|VolumeSettings|SettingsStore|QualitySetting)\b/;
    const offenders = files.filter((f) => SIMULATION.has(f.module) && NAMES.test(f.code)).map((f) => f.rel);
    expect(offenders).toEqual([]);
  });

  it('the guard has teeth: the settings live where the page and the menu can reach them, and the simulation list names real folders', () => {
    const modules = new Set(files.map((f) => f.module));
    for (const m of SIMULATION) expect(modules.has(m), m).toBe(true);
    const readers = files.filter((f) => f.imports.some((i) => SETTINGS.test(i))).map((f) => f.module);
    expect(new Set(readers), 'the settings\' own module, the page that applies them and the menu that shows them: nobody else').toEqual(new Set(['app', 'save', 'ui']));
  });
});

describe('architecture: localization (GAME-SPEC-2D §18: no interface text in the code)', () => {
  /** A non-empty string literal assigned to something the player reads. Clearing (`= ''`) is fine. */
  const LITERAL_TEXT = [
    /\.(?:textContent|innerText|innerHTML|title|placeholder|alt|ariaLabel)\s*=\s*(['"`])(?!\1)/,
    /createTextNode\(\s*(['"`])(?!\1)/,
    /setAttribute\(\s*['"](?:title|placeholder|alt|aria-label)['"]\s*,\s*(['"`])(?!\1)/,
  ];
  const hasLiteralText = (code: string): boolean => LITERAL_TEXT.some((re) => re.test(code));

  it('no ui/ file assigns a literal text to textContent / innerText / innerHTML / title / aria-label…: texts come through t(key)', () => {
    const offenders = files.filter((f) => f.module === 'ui' && hasLiteralText(f.code)).map((f) => f.rel);
    expect(offenders).toEqual([]);
  });

  it('the detector works: it catches literals and lets keys, clearing and non-text attributes through', () => {
    expect(hasLiteralText("el.textContent = 'Has caído';")).toBe(true);
    expect(hasLiteralText('el.innerHTML = `<b>Game over</b>`;')).toBe(true);
    expect(hasLiteralText("el.setAttribute('aria-label', 'Close');")).toBe(true);
    expect(hasLiteralText("el.appendChild(document.createTextNode('Hi'));")).toBe(true);
    expect(hasLiteralText("el.textContent = this.translator.t('death.title');")).toBe(false);
    expect(hasLiteralText("el.textContent = '';")).toBe(false);
    expect(hasLiteralText("el.setAttribute('role', 'status');")).toBe(false);
  });

  it('the i18n catalogs are pure data: no code in i18n/ reaches the DOM or the renderer', () => {
    const offenders = files.filter((f) => f.module === 'i18n').flatMap((f) => f.imports.filter((i) => VIEW_MODULES.has(i.split('/')[0] ?? '')).map((i) => `${f.rel} → ${i}`));
    expect(offenders).toEqual([]);
  });
});

describe('architecture: simulation determinism & hygiene', () => {
  const FORBIDDEN: Array<[RegExp, string]> = [
    [/\bsetTimeout\s*\(/, 'setTimeout (use Scheduler)'],
    [/\bsetInterval\s*\(/, 'setInterval (use Scheduler)'],
    [/\brequestAnimationFrame\s*\(/, 'requestAnimationFrame'],
    [/\bMath\.random\s*\(/, 'Math.random (use Rng)'],
    [/\bDate\.now\s*\(/, 'Date.now (inject a clock)'],
    [/\bperformance\.now\s*\(/, 'performance.now'],
    [/\bwindow\./, 'window'],
    [/\bdocument\./, 'document'],
    [/\bnavigator\./, 'navigator'],
    [/\blocalStorage\b/, 'localStorage (use a StorageAdapter)'],
    [/\baddEventListener\s*\(/, 'addEventListener (use EventBus / DisposableStore)'],
  ];

  for (const [re, label] of FORBIDDEN) {
    it(`pure files do not use ${label}`, () => {
      const offenders = pure.filter((f) => re.test(f.code)).map((f) => f.rel);
      expect(offenders).toEqual([]);
    });
  }
});
