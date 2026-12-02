import assert from 'node:assert/strict';
import { RIGS } from '@/rigs';
import { countPixels, decodePng } from '../png';
import type { Scenario } from '../scenario';

/**
 * THE RIG LAB in a real browser (`?lab=rigs`, docs/PROMPT24-LOG.md; docs/PROMPT26-LOG.md F4.8). Of the seven labs it was the only one that no scene opened — the others have their own — so nothing would have said so if a change to the renderer, to the rig system or to a rig had
 * broken it, and it is where a creature is looked at before it goes into a room. Every rig of the registry (34: the 24 creatures and the ten guardians) is built, in two poses each (idle, and the middle of its attack), by the game's own renderer, and what is asked of it
 * is what a change to a rig can silently break: that the lab knows every species the registry has (a new rig appears in it with no change to the lab), that every creature built a drawing that has a size (not nothing, not NaN, not a thousand metres), and that the page drew
 * it — vivid pixels that only they can have put there, and a draw-call count that is a number. The console stays clean (the runner fails the scenario otherwise).
 */
const SIZE = { width: 1280, height: 720, dpr: 1 } as const;

interface Box {
  w: number;
  h: number;
}

export const rigLab: Scenario = {
  name: 'rig-lab',
  async run(ctx) {
    await ctx.open('lab=rigs&id=all&pick=0,8&cols=2&manual=1', SIZE);
    const { page } = ctx;
    await page.waitForFunction('window.__rigs !== undefined', undefined, { timeout: 30000 });
    const ids = Object.keys(RIGS);
    const lab = (await page.evaluate('({ ids: window.__rigs.ids, poses: window.__rigs.poses })')) as { ids: string[]; poses: string[] };
    assert.deepEqual(lab.ids, ids, 'the lab draws every rig of the registry, in its order');
    assert.equal(lab.poses.length, 2, 'two poses each (idle, and the middle of the attack)');
    assert.ok(ids.length >= 34, `the registry has its 34 species (${ids.length})`);

    // what each species built: the box of its drawing
    await page.evaluate('window.__rigs.freeze(); window.__rigs.advance(0.25)');
    const boxes = (await page.evaluate(`window.__rigs.roots().map((r) => { const b = r.getLocalBounds(); return { w: b.width, h: b.height }; })`)) as Box[];
    assert.equal(boxes.length, ids.length * 2, 'one creature drawn per species and pose');
    const bad = boxes.map((b, i) => ({ b, who: `${ids[Math.floor(i / 2)]} (${lab.poses[i % 2]})` })).filter(({ b }) => !(Number.isFinite(b.w) && Number.isFinite(b.h) && b.w > 0.2 && b.h > 0.2 && b.w < 30 && b.h < 30));
    assert.deepEqual(
      bad.map((x) => `${x.who}: ${x.b.w} × ${x.b.h} m`),
      [],
      'every creature has a drawing with a size between a hand and a house (finite, not empty, not enormous)',
    );

    // and the page drew them
    await page.evaluate('window.__rigs.frame()');
    const draws = (await page.evaluate('window.__rigs.frame()')) as number;
    assert.ok(Number.isFinite(draws) && draws > 0, `the frame counted its draw calls (${draws})`);
    await ctx.shot('a-01-rig-lab');
    const image = decodePng(await page.screenshot());
    // the creatures are drawn with light (violet for the ink ones, orange for the ash ones, white for the crystal ones): vivid or bright pixels, which the sky (dark blue) and the floor (slate) have none of
    const vivid = countPixels(image, (r, g, b) => (Math.max(r, g, b) >= 150 && Math.max(r, g, b) - Math.min(r, g, b) >= 40) || Math.min(r, g, b) >= 170);
    assert.ok(vivid >= 400, `the creatures are on the page (${vivid} px of their light)`);
    console.log(`  rig-lab: ${ids.length} rigs × 2 poses built, every drawing between ${Math.min(...boxes.map((b) => Math.min(b.w, b.h))).toFixed(2)} m and ${Math.max(...boxes.map((b) => Math.max(b.w, b.h))).toFixed(1)} m; ${draws} draw calls for the whole sheet; ${vivid} px of light`);
    assert.deepEqual(ctx.errors, [], 'no console errors');
  },
};
