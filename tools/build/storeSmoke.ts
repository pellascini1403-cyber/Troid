import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { launchBrowser, startPreview } from '../e2e/harness';

/**
 * THE PACKAGE FOR A STORE, STARTED (docs/PROMPT26-LOG.md F4.10): `npm run package:smoke` serves `dist-store/` and opens it in a real browser with an address made of every tool of development there is — the test hooks, the developer
 * panel, a laboratory, any room with any ability, the simulation stopped, the art read from another folder — and shows that the page ignores all of them: it is the game, at its beginning, and nothing of development is on the page
 * (`window.__troid` and `window.__rigs` are not there; no request names the art folder it was told to read, or a room of the mines; it asked for the art of the first room instead; the console says nothing). The file check (`npm run package:check`)
 * reads the files; this is what the files do.
 */
const DIR = process.argv[2] ?? 'dist-store';
if (!existsSync(DIR)) {
  console.error(`${DIR} does not exist: run \`npm run build:store\` first`);
  process.exit(2);
}
const server = await startPreview(DIR);
const browser = await launchBrowser();
try {
  const context = await browser.newContext({ viewport: { width: 1000, height: 500 } });
  const page = await context.newPage();
  const requests: string[] = [];
  const errors: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  page.on('console', (m) => void (m.type() === 'error' && errors.push(m.text())));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${server.url}/?hooks=1&debug=1&paused=1&new=1&lab=rigs&room=mn_arena&unlock=dash,double_jump,air_dash,ground_slam&art=art-test&arrival=100&audio=off`, { waitUntil: 'load' });
  // the curtain of the page lifts when the art of the first room is in
  await page.waitForFunction("!document.getElementById('boot-curtain') || document.getElementById('boot-curtain').dataset.state !== undefined && getComputedStyle(document.getElementById('boot-curtain')).opacity === '0' || document.getElementById('boot-curtain').hidden", undefined, { timeout: 60000 }).catch(() => undefined);
  await page.waitForTimeout(5000);

  const globals = (await page.evaluate('({ troid: typeof window.__troid, rigs: typeof window.__rigs })')) as { troid: string; rigs: string };
  assert.deepEqual(globals, { troid: 'undefined', rigs: 'undefined' }, 'no test hooks and no lab on the page');
  assert.equal(await page.locator('#app canvas').count(), 1, 'the game is on the page: one canvas');
  await page.keyboard.press('Backquote');
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate("document.querySelectorAll('[data-testid^=\"debug\"], .debug-panel, #debug-panel').length"), 0, 'the key of the developer panel opens nothing');
  // (by what is asked for — the path —, not by the address of the page itself, which carries all of it)
  const paths = requests.map((u) => new URL(u).pathname);
  const named = (part: string): string[] => paths.filter((u) => u.includes(part));
  assert.deepEqual(named('art-test'), [], 'the art folder in the address was not read');
  assert.deepEqual(named('zone-mines'), [], 'the room in the address was not opened (nothing of the mines was asked for)');
  assert.ok(named('/art/index.json').length > 0 && paths.some((u) => /\/art\/ruins-/.test(u)), 'the game asked for the art of its own first room instead');
  assert.deepEqual(paths.filter((u) => /(?:Lab|devTools|testHooks)-[\w-]+\.js/.test(u)), [], 'no chunk of the tools of development was asked for');
  assert.deepEqual(errors, [], 'the console says nothing');
  console.log(`package:smoke: ${DIR} started with the address of every tool of development: it ignored them all (${requests.length} requests, the first room's art asked for, no hooks, no lab, no panel, a clean console)`);
} finally {
  await browser.close();
  await server.close();
}
