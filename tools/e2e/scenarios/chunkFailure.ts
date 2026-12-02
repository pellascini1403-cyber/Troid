import assert from 'node:assert/strict';
import { frames } from '../frames';
import { countPixels, decodePng, type PixelTest } from '../png';
import type { Scenario } from '../scenario';

/**
 * A GAME WHOSE LAZY CODE DOES NOT ARRIVE (docs/PROMPT26-LOG.md F4.8). What is seen of a boss, and the drawings of the creatures, are chunks the page fetches after its first frame — on a phone, over a network that fails, a request that does not come back —
 * and the measure of what the scenes run found that no scene ever made one of those requests fail: the lines of `Game2D` that say what happens (`requestBossViews` forgets a failed request so that the next boss asks again; a boss is made without its rig; its picture
 * is an empty container, a `LateView`, until the code comes) were run by nobody. This scene makes them fail, in the chamber of the Crystal Colossus (a boss with a rig, and canopies that are drawn by the boss's chunk): the two chunks are refused from the first byte.
 * What must hold: the page starts and shows the room, the guardian wakes and fights (the simulation never waits for a picture), the frames go on, the hero answers the keyboard, nothing is thrown that is not the refused request itself — and the canopy, which the chunk
 * would have drawn, is not on the screen, because the chunk never came (the same crystal that the `canopy` scene counts when it does).
 */
const SIZE = { width: 1000, height: 500, dpr: 1 } as const;
const isCrystal: PixelTest = (r, g, b) => r >= 120 && g >= 150 && b >= 180 && b - r < 90;
/** The two chunks, in the production build (`assets/<name>-<hash>.js`) and in the development server (`src/app/<name>.ts`). */
const REFUSED = /(?:\/assets\/(?:bossViews|rigs)-[\w-]+\.js|\/src\/app\/(?:bossViews|rigs)\.ts)(?:\?.*)?$/;
/** What the page says about a request that was refused (and nothing else is allowed to be said). */
const EXPECTED = /(?:bossViews|rigs)|Failed to fetch dynamically imported module|ERR_FAILED|Failed to load resource/;

export const chunkFailure: Scenario = {
  name: 'chunk-failure',
  async run(ctx) {
    const refused: string[] = [];
    await ctx.open('room=mn_arena&unlock=dash,double_jump,air_dash,ground_slam', {
      ...SIZE,
      waitForCosmetics: false, // (the page's own "cosmetics are in" would never be true: two of them are refused)
      prepare: async (context) => {
        await context.route(REFUSED, (route) => {
          refused.push(new URL(route.request().url()).pathname);
          return route.abort('failed');
        });
      },
    });
    const { page } = ctx;
    assert.ok(refused.length >= 2, `the boss's views and the rigs were asked for, and refused (${refused.join(', ')})`);

    // the room is there and plays: the guardian wakes when the hero crosses the line of the arena, and acts on its own
    await ctx.teleport(12, 2);
    await ctx.step(10);
    let s = await ctx.state();
    assert.equal(s.room, 'mn_arena', 'the chamber is open');
    assert.ok(s.boss, 'the Colossus is there — the simulation did not wait for its picture');
    const tick0 = s.now ?? 0;
    await ctx.step(240);
    s = await ctx.state();
    assert.ok((s.now ?? 0) >= tick0 + 240, 'and the simulation goes on without it');
    assert.notEqual(s.boss!.state, 'dormant', `the guardian is awake and fighting (${s.boss!.state}, ${s.boss!.hp} of ${s.boss!.maxHp})`);

    // in real time: the frames go on being drawn, the hero answers the keyboard
    await ctx.teleport(32, 2);
    await page.evaluate('window.__troid.resume()');
    const before = await page.evaluate<number>('window.__troid.frameStats().drawn');
    const x0 = (await ctx.state()).x;
    await page.keyboard.down('KeyD');
    await page.waitForTimeout(1200);
    await page.keyboard.up('KeyD');
    await page.evaluate('window.__troid.pause()');
    const after = await page.evaluate<number>('window.__troid.frameStats().drawn');
    assert.ok(after > before + 2, `the page goes on drawing (${after - before} pictures in a second)`);
    assert.ok((await ctx.state()).x !== x0 || (await ctx.state()).now! > tick0 + 240, 'and the hero answers the keys');

    // the canopy is not drawn: the code that draws it did not arrive (its entity is there, whole, and it still shelters: that is the simulation's)
    await frames(page, 6);
    const [a, b] = (await page.evaluate(`[window.__troid.worldToScreen(29.6, 4.6), window.__troid.worldToScreen(34.4, 4.0)]`)) as Array<{ x: number; y: number }>;
    const crystal = countPixels(decodePng(await page.screenshot()), isCrystal, { x0: Math.floor(Math.min(a!.x, b!.x)), x1: Math.ceil(Math.max(a!.x, b!.x)), y0: Math.floor(Math.min(a!.y, b!.y)), y1: Math.ceil(Math.max(a!.y, b!.y)) });
    assert.ok(crystal < 200, `the slab of the canopy is not on the screen (${crystal} px of pale crystal where the \`canopy\` scene counts thousands)`);
    const pieces = (await page.evaluate('window.__troid.state().pieces')) as Array<{ id: string; hp: number }>;
    assert.equal(pieces.length, 2, 'the canopies are in the simulation, as they always are');
    assert.ok(pieces.every((p) => p.hp > 0 && p.hp <= 6), 'whole or cracked, and still sheltering');
    await ctx.shot('a-01-without-the-boss-views');

    // the console says the refusal and nothing else: whatever else is said is a fault of the game, not of the network
    const others = ctx.errors.filter((e) => !EXPECTED.test(e));
    assert.deepEqual(others, [], 'nothing is thrown that is not the refused request itself');
    assert.ok(ctx.errors.some((e) => EXPECTED.test(e)), 'the refusal was seen by the page');
    ctx.errors.length = 0; // (said and accounted for: the runner fails a scene that leaves errors, and these were the point)
  },
};
