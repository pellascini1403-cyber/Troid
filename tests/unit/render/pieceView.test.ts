// @vitest-environment happy-dom
import type { Container, Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { PieceView, type PieceLike } from '@/render/PieceView';

/**
 * What the player sees of a canopy of crystal (docs/PROMPT26-LOG.md F3.7): a pale slab with teeth under it and a light, hung where its box is; cracks that grow as rocks fall on it; a flash for the rock that has just landed; and, when it breaks, pieces that fall and
 * fade until nothing is left. The view decides nothing: the entity's `hp` and `view` are what it reads — and while the game is paused (`dt = 0`) nothing of it moves.
 */
function piece(patch: { hp?: number; hit?: number; broken?: boolean } = {}): PieceLike & { hp: number; view: { hit: number; broken: boolean } } {
  return { rect: { x0: 29.5, y0: 4.2, x1: 34.5, y1: 4.6 }, hp: patch.hp ?? 6, max: 6, view: { hit: patch.hit ?? 0, broken: patch.broken ?? false } };
}
const part = (v: PieceView, name: 'light' | 'teeth' | 'body' | 'cracks' | 'flash' | 'shards'): Container => v.root.children[['light', 'teeth', 'body', 'cracks', 'flash', 'shards'].indexOf(name)] as Container;
/** One crack is one stroke: the instructions of the graphics it is drawn on. */
const cracks = (v: PieceView): number => (part(v, 'cracks') as Graphics).context.instructions.length;

describe('PieceView: the canopy', () => {
  it('hangs where its box is (view space is y-down: the top-left corner of the slab)', () => {
    const v = new PieceView(piece());
    expect(v.root.x).toBe(29.5);
    expect(v.root.y).toBeCloseTo(-4.6, 9);
    expect('additive' in v, 'it is a ledge, drawn with the actors, not a light').toBe(false);
  });

  it('whole: no cracks and no flash; the light under it breathes', () => {
    const v = new PieceView(piece());
    v.sync(1, 0);
    expect(cracks(v)).toBe(0);
    expect(part(v, 'flash').alpha).toBe(0);
    const a = part(v, 'light').alpha;
    v.sync(1, 0.4);
    expect(part(v, 'light').alpha).not.toBe(a);
    expect(Math.abs(part(v, 'light').alpha - 0.85)).toBeLessThanOrEqual(0.15 + 1e-9);
  });

  it('cracks grow as the rocks that are left go down, one set at a time, and never more than five', () => {
    const p = piece();
    const v = new PieceView(p);
    const seen: number[] = [];
    for (const hp of [6, 5, 4, 3, 2, 1]) {
      p.hp = hp;
      v.sync(1, 0);
      seen.push(cracks(v));
    }
    expect(seen[0]).toBe(0);
    expect(seen[1]).toBeGreaterThan(0);
    expect(seen, 'never fewer than before').toEqual([...seen].sort((a, b) => a - b));
    expect(seen[5]).toBe(5);
    expect(Math.max(...seen)).toBeLessThanOrEqual(5);
  });

  it('a rock that has just landed flashes white, in proportion to how fresh it is, and the slab jolts', () => {
    const p = piece({ hp: 5, hit: 1 });
    const v = new PieceView(p);
    v.sync(1, 0);
    expect(part(v, 'flash').alpha).toBeCloseTo(0.7, 6);
    const rest = -4.6;
    p.view.hit = 0.5;
    v.sync(1, 0);
    expect(part(v, 'flash').alpha).toBeCloseTo(0.35, 6);
    p.view.hit = 0;
    v.sync(1, 0);
    expect(part(v, 'flash').alpha).toBe(0);
    expect(v.root.y, 'and it is back where it hangs').toBeCloseTo(rest, 9);
  });

  it('draws the same canopy every time (nothing in it is random): two views of the same box are the same picture', () => {
    const a = new PieceView(piece({ hp: 2 }));
    const b = new PieceView(piece({ hp: 2 }));
    a.sync(1, 0);
    b.sync(1, 0);
    // (what each part is made of — the steps it was drawn with — and the box it covers)
    const shape = (v: PieceView, name: 'light' | 'teeth' | 'body' | 'cracks'): unknown => {
      const g = part(v, name) as Graphics;
      const box = g.getLocalBounds();
      return { steps: g.context.instructions.map((i) => i.action), box: [box.x, box.y, box.width, box.height] };
    };
    for (const name of ['light', 'teeth', 'body', 'cracks'] as const) expect(shape(a, name), name).toEqual(shape(b, name));
  });
});

describe('PieceView: when it breaks', () => {
  it('the slab, its teeth and its cracks go, and pieces take their place', () => {
    const p = piece({ hp: 0, broken: true });
    const v = new PieceView(p);
    v.sync(1, 0);
    expect([part(v, 'body').visible, part(v, 'teeth').visible, part(v, 'cracks').visible, part(v, 'light').visible]).toEqual([false, false, false, false]);
    expect(part(v, 'shards').children.length).toBe(9);
    expect(part(v, 'flash').visible, 'no ghost of the slab in white').toBe(false);
  });

  it('the pieces fall and fade, and in under a second nothing of the canopy is left to draw', () => {
    const v = new PieceView(piece({ hp: 0, broken: true }));
    v.sync(1, 0);
    const shard = part(v, 'shards').children[0]!;
    const y0 = shard.y;
    v.sync(1, 0.3);
    expect(shard.y, 'it fell').toBeGreaterThan(y0);
    expect(shard.alpha, 'and is fading').toBeLessThan(1);
    expect(v.root.visible).toBe(true);
    v.sync(1, 0.7);
    expect(v.root.visible, 'a second on, it is gone').toBe(false);
  });

  it('while the game is paused nothing moves: the pieces hang where they were', () => {
    const v = new PieceView(piece({ hp: 0, broken: true }));
    v.sync(1, 0);
    const shard = part(v, 'shards').children[0]!;
    const at = [shard.x, shard.y, shard.alpha];
    for (let i = 0; i < 30; i++) v.sync(1, 0);
    expect([shard.x, shard.y, shard.alpha]).toEqual(at);
    expect(v.root.visible).toBe(true);
  });

  it('breaks only once, however many frames it is told: no more pieces than nine', () => {
    const v = new PieceView(piece({ hp: 0, broken: true }));
    for (let i = 0; i < 20; i++) v.sync(1, 1 / 60);
    expect(part(v, 'shards').children.length).toBe(9);
  });

  it('is destroyed with its children and does not throw', () => {
    const v = new PieceView(piece({ hp: 0, broken: true }));
    v.sync(1, 0.1);
    expect(() => v.destroy()).not.toThrow();
    expect(v.root.destroyed).toBe(true);
  });
});
