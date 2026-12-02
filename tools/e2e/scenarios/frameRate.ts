import assert from 'node:assert/strict';
import type { Page } from 'playwright-core';
import { FrameCap } from '@/app/frameCap';
import type { Ctx, Scenario } from '../scenario';

/**
 * THE FRAME RATE, in a real browser (docs/PROMPT26-LOG.md F2.4): the player can ask for 30 pictures a second instead of 60 — a battery saver — and it changes how many pictures the page makes, never what the game does. Through the pause menu, the way a person
 * does it: choose 30; the page draws about half of its animation frames and lets the rest go, the simulation takes its ticks on the frames that are let go as on the ones that are drawn (it is a fixed 60 Hz stepper that does not look at what is drawn), the choice is saved and is there after a reload, and 60 puts
 * every frame back. Headless Chromium draws in software and its animation frames come at whatever rate the machine gives — on a CI runner 7 to 15 a second, and in bursts —, so what is asked of the cap does not depend on that rate: the scene LOGS the timestamp of every
 * animation frame the page got in the window (a second `requestAnimationFrame` loop of its own, the same timestamps the game's loop is handed) and replays them through a fresh `FrameCap`: the pictures the page drew must be the ones the rule admits for the frames it
 * really got (within two, for the edges of the window) — on a page that gets 60 a second that is half of them, on a slow one nearly all (a cap never makes a slow game slower) and on a bursty one fewer than its share, because two frames 10 ms apart are one picture at 30 a second.
 * The rhythm itself — 60, 120, 144 Hz, jitter, pauses — is proven by `tests/unit/app/frameCap.test.ts`.
 */
const SIZE = { width: 844, height: 390, dpr: 1 };
const q = (page: Page, id: string): ReturnType<Page['locator']> => page.locator(`[data-testid="${id}"]`);

interface Stats {
  rate: 60 | 30;
  drawn: number;
  letGo: number;
}
const frames = async (page: Page): Promise<Stats> => (await page.evaluate('window.__troid.frameStats()')) as Stats;
const now = async (ctx: Ctx): Promise<number> => (await ctx.state()).now ?? 0;

/** What the page did in `ms` of real time: its animation frames, the pictures it made, the ticks the simulation took and what a cap at `rate` admits of the frames the page really got (their timestamps are logged by a loop of the scene's own). */
interface Sums {
  ticks: number;
  ms: number;
  n: number;
}
async function measure(ctx: Ctx, ms: number, rate: 60 | 30): Promise<{ frames: number; drawn: number; letGo: number; ticks: number; hz: number; tickHz: number; expected: number; classes: { drawn: Sums; skipped: Sums } }> {
  const a = (await ctx.page.evaluate(
    `(() => { window.__raf = []; window.__rafOn = true; const tick = (t) => { if (!window.__rafOn) return; window.__raf.push([t, window.__troid.session.now]); requestAnimationFrame(tick); }; requestAnimationFrame(tick); return window.__troid.frameStats(); })()`,
  )) as Stats;
  const t0 = await now(ctx);
  const w0 = Date.now();
  await ctx.page.waitForTimeout(ms);
  const end = (await ctx.page.evaluate('(() => { window.__rafOn = false; return { stats: window.__troid.frameStats(), raf: window.__raf }; })()')) as { stats: Stats; raf: Array<[number, number]> };
  const b = end.stats;
  const t1 = await now(ctx);
  const seconds = (Date.now() - w0) / 1000;
  const drawn = b.drawn - a.drawn;
  const letGo = b.letGo - a.letGo;
  const cap = new FrameCap(rate);
  const admitted = end.raf.map(([t]) => cap.admit(t));
  const expected = admitted.filter(Boolean).length;
  // what the simulation did in each animation frame (the scene's loop runs after the game's in the same frame, so the tick it reads has the frame's ticks in it), told apart by whether the cap drew that frame or let it go
  const classes = { drawn: { ticks: 0, ms: 0, n: 0 }, skipped: { ticks: 0, ms: 0, n: 0 } };
  for (let i = 1; i < end.raf.length; i++) {
    const c = admitted[i] ? classes.drawn : classes.skipped;
    c.ticks += end.raf[i]![1] - end.raf[i - 1]![1];
    c.ms += end.raf[i]![0] - end.raf[i - 1]![0];
    c.n++;
  }
  return { frames: drawn + letGo, drawn, letGo, ticks: t1 - t0, hz: (drawn + letGo) / seconds, tickHz: (t1 - t0) / seconds, expected, classes };
}

async function chooseFrameRate(ctx: Ctx, rate: 60 | 30): Promise<void> {
  const { page } = ctx;
  await q(page, 'pause-button').click();
  await page.waitForSelector('[data-testid="pause-menu"][data-open="1"]', { timeout: 15000 });
  await q(page, 'pause-settings').click();
  await page.waitForSelector('[data-testid="settings-screen"][data-open="1"]', { timeout: 15000 });
  assert.equal(await q(page, 'settings-framerate').isVisible(), true, 'the frame rate is on the settings screen');
  await q(page, `settings-framerate-${rate}`).click();
  assert.equal(await q(page, `settings-framerate-${rate}`).getAttribute('aria-pressed'), 'true', `${rate} is pressed`);
  assert.equal((await frames(page)).rate, rate, `the game draws at ${rate} from the next frame`);
  await q(page, 'settings-back').click();
  await q(page, 'pause-resume').click();
  await page.waitForSelector('[data-testid="pause-menu"][data-open="0"]', { state: 'attached' });
  assert.equal((await ctx.state()).menuOpen, false);
}

export const frameRate: Scenario = {
  name: 'frameRate',
  async run(ctx) {
    await ctx.open('new=1', SIZE);
    const { page } = ctx;
    await page.evaluate('window.__troid.resume()'); // a player's game: the loop runs in real time
    await page.waitForTimeout(1500); // (the first frames: textures go to the GPU)

    // ================================================================================================ 60: every frame is drawn
    assert.equal((await frames(page)).rate, 60, 'a game starts at 60');
    const full = await measure(ctx, 3000, 60);
    assert.equal(full.letGo, 0, `at 60 not one frame is let go (${full.drawn} drawn)`);
    assert.ok(Math.abs(full.drawn - full.expected) <= 2, `and the rule admits what it drew (${full.drawn} against ${full.expected})`);
    assert.ok(full.ticks > 30, `the simulation is running (${full.ticks} ticks in 3 s)`);
    console.log(`  frameRate: at 60 the page had ${full.hz.toFixed(1)} animation frames a second, all drawn; the simulation took ${full.tickHz.toFixed(1)} ticks a second`);

    // ================================================================================================ 30: about half, the same simulation
    await chooseFrameRate(ctx, 30);
    await page.evaluate('window.__troid.resume()');
    await page.waitForTimeout(600);
    const half = await measure(ctx, 3000, 30);
    const share = half.drawn / Math.max(1, half.frames);
    // the rule, applied to the frames this page really got: what it drew is what a cap at 30 admits of their timestamps (within two: the first frame of the window and the one the page was in when it ended)
    assert.ok(Math.abs(half.drawn - half.expected) <= 2, `the page drew ${half.drawn} pictures of its ${half.frames} frames; the cap's rule admits ${half.expected} of the timestamps it logged`);
    if (half.hz >= 50) assert.ok(share >= 0.4 && share <= 0.62, `on a page with ${half.hz.toFixed(1)} frames a second the cap draws about half of them (${half.drawn} of ${half.frames}: ${(share * 100).toFixed(0)} %)`);
    assert.ok(half.drawn / (half.frames / Math.max(1, half.hz)) <= 33, `no more than ~30 pictures a second (${(half.drawn / (half.frames / Math.max(1, half.hz))).toFixed(1)})`);
    // the simulation does not look at it: in the same window, on the same machine, the frames the cap LET GO took the simulation's ticks at the same rate (per millisecond of real time) as the frames it drew. (This replaced a comparison with the
    // ticks a second of the window at 60, which failed the CI run 171: 56 against 43 on a runner whose own frame rate had halved between the two windows — a measure of the machine, not of the cap.)
    assert.ok(half.ticks > 20, `the simulation is running (${half.ticks} ticks in 3 s)`);
    const { drawn: dr, skipped: sk } = half.classes;
    if (dr.n >= 5 && sk.n >= 5) {
      const perSecond = (c: Sums): number => (c.ticks / c.ms) * 1000;
      assert.ok(perSecond(sk) >= perSecond(dr) * 0.6, `the ${sk.n} frames that were let go took the simulation's ticks at ${perSecond(sk).toFixed(1)} a second and the ${dr.n} that were drawn at ${perSecond(dr).toFixed(1)}: the simulation does not depend on what is drawn`);
    }
    console.log(`  frameRate: at 30 the page had ${half.hz.toFixed(1)} animation frames a second and drew ${half.drawn} of ${half.frames} (${(share * 100).toFixed(0)} %; the rule admits ${half.expected}); the simulation took ${half.tickHz.toFixed(1)} ticks a second (60: ${full.tickHz.toFixed(1)}); frames let go: ${sk.n}, drawn: ${dr.n}, ticks a second in each: ${sk.n >= 1 ? ((sk.ticks / sk.ms) * 1000).toFixed(1) : '—'} and ${dr.n >= 1 ? ((dr.ticks / dr.ms) * 1000).toFixed(1) : '—'}`);

    // ================================================================================================ saved, and there after a reload
    await page.waitForTimeout(400);
    const saved = (await page.evaluate("localStorage.getItem('troid.settings')")) as string | null;
    assert.match(saved ?? '', /"frameRate":30/, `the choice is saved (${saved})`);
    await page.reload();
    await page.waitForFunction('window.__troid && window.__troid.ready()', undefined, { timeout: 30000 });
    await page.waitForFunction('window.__troid.effectsReady()', undefined, { timeout: 30000 });
    assert.equal((await frames(page)).rate, 30, 'the next visit starts at 30');
    await page.evaluate('window.__troid.resume()');

    // ================================================================================================ 60 again: every frame is drawn again
    await chooseFrameRate(ctx, 60);
    await page.evaluate('window.__troid.resume()');
    await page.waitForTimeout(600);
    const back = await measure(ctx, 2000, 60);
    assert.equal(back.letGo, 0, `back at 60 not one frame is let go (${back.drawn} drawn)`);
    const savedBack = (await page.evaluate("localStorage.getItem('troid.settings')")) as string | null;
    assert.match(savedBack ?? '', /"frameRate":60/, 'and that is saved too');
    console.log('  frameRate: 30 saved and kept across a reload; 60 puts every frame back');
    assert.deepEqual(ctx.errors, [], 'no console errors');
  },
};
