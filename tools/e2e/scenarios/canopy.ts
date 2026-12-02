import assert from 'node:assert/strict';
import { seed } from '../bossKit';
import { frames } from '../frames';
import { countPixels, decodePng, type PixelTest } from '../png';
import type { Scenario } from '../scenario';

/**
 * THE CANOPIES OF CRYSTAL in a real browser (docs/PROMPT26-LOG.md F3.7): the chamber of the Crystal Colossus has two ledges of crystal 2.6 m over its floor, and the rocks the guardian brings down from the roof stop on them. Two things are looked at, on the real page,
 * with the real guardian and the real renderer: that the canopy is THERE — its pale slab is counted on screen before the fight and is gone after it has broken (the view, which is lazy code that the page fetches with the boss's) — and that it does what it says: a hero held
 * under the west canopy is not struck by one rock of the Colossus while it stands, each rock that lands on it is one crack (the hp the page reports goes down by one at a time), and when it has broken the next rock strikes. The fight is advanced by the page's own stepper, the
 * hero put back under the canopy and given their life back every few ticks — what is counted is each blow, not how many a hero could take. The console stays clean (the runner fails the scenario otherwise).
 */
const SIZE = { width: 1000, height: 500, dpr: 1 } as const;
const SAVE = {
  saveVersion: 1,
  at: { room: 'mn_arena', entry: 'west' },
  checkpoint: { room: 'mn_arena', entry: 'west' },
  flags: ['broken:r3_seal', 'defeated:r1_slime', 'defeated:r2_slime', 'defeated:r4_boss', 'defeated:rt_boss', 'defeated:mr_boss', 'taken:air_dash', 'taken:card_spirit_bolt'],
  abilities: ['air_dash', 'dash', 'double_jump', 'ground_slam', 'magic_attack', 'wall_jump'],
  cards: { owned: ['card_spirit_bolt'], equipped: 'card_spirit_bolt' },
  bottleSlots: 3,
};
/** Under the west canopy (x 29.5 … 34.5), on the floor (y = 2). */
const UNDER = { x: 32, y: 2 };
/** The pale crystal of the slab: lighter than the dark blue of the cave and cooler than the hero's cyan glow (the colours of `PieceView`: `worldHaze`, `worldGlow`). */
const isCrystal: PixelTest = (r, g, b) => r >= 120 && g >= 150 && b >= 180 && b - r < 90;

interface PieceState {
  id: string;
  hp: number;
  max: number;
  broken: boolean;
}

export const canopy: Scenario = {
  name: 'canopy',
  async run(ctx) {
    await ctx.open('paused=1', SIZE);
    await seed(ctx, SAVE);
    await ctx.page.evaluate('window.__troid.pause()');
    const sess = (code: string): Promise<unknown> => ctx.page.evaluate(`(() => { const s = window.__troid.session; ${code} })()`);
    const pieces = (): Promise<PieceState[]> => ctx.page.evaluate('window.__troid.state().pieces') as Promise<PieceState[]>;
    let s = await ctx.state();
    assert.equal(s.room, 'mn_arena', 'the saved game opens in the Colossus chamber');
    let [west, east] = await pieces();
    assert.deepEqual([west!.id, west!.hp, west!.max, east!.id, east!.hp, east!.max], ['canopy_w', 6, 6, 'canopy_e', 6, 6], 'two canopies, whole');

    // what is on screen of the west canopy: the strip of its slab, from its left end to its right and 0.7 m down from the top
    const slab = async (): Promise<{ x0: number; y0: number; x1: number; y1: number }> => {
      const [a, b] = (await ctx.page.evaluate(`[window.__troid.worldToScreen(29.6, 4.6), window.__troid.worldToScreen(34.4, 4.0)]`)) as Array<{ x: number; y: number }>;
      return { x0: Math.floor(Math.min(a!.x, b!.x)), x1: Math.ceil(Math.max(a!.x, b!.x)), y0: Math.floor(Math.min(a!.y, b!.y)), y1: Math.ceil(Math.max(a!.y, b!.y)) };
    };
    const crystalOnScreen = async (): Promise<number> => {
      await frames(ctx.page, 4);
      const region = await slab();
      return countPixels(decodePng(await ctx.page.screenshot()), isCrystal, region);
    };

    // ================================================================================================ it is there
    await ctx.teleport(UNDER.x, UNDER.y);
    await ctx.step(20);
    await frames(ctx.page, 30); // (the boss's views are a chunk of their own: the canopy is drawn the moment they are in)
    const whole = await crystalOnScreen();
    assert.ok(whole > 600, `the slab of the canopy shows on screen (${whole} px of pale crystal in its strip)`);
    await ctx.shot('a-01-canopy-whole');

    // ================================================================================================ the fight: wake the guardian, stand under the canopy, count what strikes
    await sess(`window.__rocks = []; window.__cracks = []; s.bus.on('combat:hit', (e) => { if (e.attackId === 'colossus_rockfall' && e.targetId === s.player.id) window.__rocks.push(s.now); }); s.bus.on('piece:hit', (e) => window.__cracks.push({ tick: s.now, id: e.id, hp: e.hp }));`);
    await ctx.teleport(12, 2); // the feet cross the line of the arena: the doors shut and the guardian wakes
    await ctx.step(4);
    assert.equal(await sess(`return s.entities.some((e) => e.kind === 'guardian' || e.def?.id === 'boss_colossus')`), true, 'the Colossus is awake');
    const read = (): Promise<{ rocks: number[]; cracks: Array<{ tick: number; id: string; hp: number }> }> => ctx.page.evaluate('({ rocks: window.__rocks, cracks: window.__cracks })') as never;
    let ticks = 0;
    while (ticks < 9000) {
      await ctx.teleport(UNDER.x, UNDER.y);
      await sess('s.player.health.heal(99);');
      await ctx.step(6);
      ticks += 6;
      [west] = await pieces();
      if (west!.broken && (await read()).rocks.length > 0) break;
    }
    const seen = await read();
    s = await ctx.state();
    [west, east] = await pieces();
    assert.equal(west!.hp, 0, `the west canopy broke under the rocks (${ticks} ticks)`);
    assert.equal(west!.broken, true, 'and says so');
    const mine = seen.cracks.filter((c) => c.id === 'canopy_w').map((c) => c.hp);
    assert.deepEqual(mine, [5, 4, 3, 2, 1, 0], 'one crack at a time, six in all');
    const brokeAt = seen.cracks.find((c) => c.id === 'canopy_w' && c.hp === 0)!.tick;
    assert.ok(seen.rocks.length > 0, 'the next rock that fell on the hero struck them');
    assert.ok(Math.min(...seen.rocks) >= brokeAt, `and not one before the canopy broke (first strike at tick ${Math.min(...seen.rocks)}, the canopy broke at ${brokeAt})`);
    console.log(`  canopy: the west one broke after ${brokeAt - (seen.cracks[0]?.tick ?? 0)} ticks of cover (the east one has ${east!.hp} of ${east!.max} left); ${seen.rocks.length} rock(s) struck the hero, all after that`);
    await ctx.shot('a-02-canopy-broken');

    // ================================================================================================ and when it has broken, it is gone from the screen (the shards fade in about a second)
    await ctx.page.evaluate('window.__troid.advanceActors(1.2)'); // (the animation clock stands still while the game is paused: the shards fall by hand)
    await ctx.step(90);
    const gone = await crystalOnScreen();
    assert.ok(gone < whole * 0.25, `the slab is gone from the screen once it has broken (${gone} px against ${whole} px)`);
    assert.equal(await sess(`return s.collision.get('piece:canopy_w').enabled`), false, 'and it is no longer a floor');
    console.log(`  canopy: ${whole} px of pale crystal in the strip of the slab while it stood, ${gone} px once it had broken and its pieces had fallen`);
  },
};
