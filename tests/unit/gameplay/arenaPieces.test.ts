import { describe, expect, it } from 'vitest';
import type { Rect } from '@/core/math';
import { ArenaPieces, PIECE_HIT_TICKS, type PieceState } from '@/gameplay/ArenaPieces';
import { CollisionWorld } from '@/world/collision';
import type { PieceDef } from '@/world/RoomDefinition';

/**
 * THE PIECES OF AN ARENA (docs/PROMPT26-LOG.md F3.7): a canopy of crystal that the rocks of the guardian stop on and wear down. What is proved here is the rule — which part of a falling column is still dangerous, what a rock does to a canopy, what
 * a broken one stops — on plain boxes; `tests/integration/arenaPieces.test.ts` proves it in the real chamber with the real guardian.
 */
const CANOPY: PieceDef = { id: 'c', x0: 10, y0: 4.2, x1: 15, y1: 4.6, hp: 3 };
const FLOOR = 2;
/** A column of rock 2 m wide from the floor up to 17: what the Colossus's rockfall submits. */
const column = (cx: number, w = 2): Rect => ({ x0: cx - w / 2, x1: cx + w / 2, y0: FLOOR, y1: 17 });
/** A hero standing at `x` with the feet at `y`: 0.7 m wide, 1.7 m tall. */
const hero = (x: number, y = FLOOR): Rect => ({ x0: x - 0.35, x1: x + 0.35, y0: y, y1: y + 1.7 });
const touches = (a: Rect, b: Rect): boolean => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
const struck = (parts: Rect[], body: Rect): boolean => parts.some((p) => touches(p, body));

function make(defs: PieceDef[] = [CANOPY]): { pieces: ArenaPieces; world: CollisionWorld; hits: Array<[PieceState, number, number]> } {
  const world = new CollisionWorld();
  const hits: Array<[PieceState, number, number]> = [];
  const pieces = new ArenaPieces(defs, world, { hit: (p, x, y) => void hits.push([{ id: p.id, rect: p.rect, hp: p.hp, max: p.max }, x, y]) });
  return { pieces, world, hits };
}

describe('the canopy as a roof: what is still dangerous of a column that falls', () => {
  it('with no pieces in the room the column is whole', () => {
    const { pieces } = make([]);
    expect(pieces.shelter(column(12))).toEqual([column(12)]);
  });

  it('a hero under the canopy is not struck by a column that falls on it; a hero ON it, beside it or beyond it is', () => {
    const { pieces } = make();
    const parts = pieces.shelter(column(12));
    expect(struck(parts, hero(12)), 'under').toBe(false);
    expect(struck(parts, hero(12, 4.6)), 'on top').toBe(true);
    expect(struck(pieces.shelter(column(8)), hero(8)), 'a column beside it').toBe(true);
    expect(struck(pieces.shelter(column(12)), hero(18)), 'a hero beyond it, out of the column').toBe(false);
  });

  it('a column half over the canopy is cut: the half that is not over it still falls to the floor, the half over it stops on it', () => {
    const { pieces } = make();
    const parts = pieces.shelter(column(10, 2)); // x 9 … 11, the canopy starts at 10
    expect(struck(parts, hero(9.4)), 'on the side that is not under').toBe(true);
    expect(struck(parts, hero(10.6)), 'on the side that is').toBe(false);
    expect(struck(parts, hero(10.6, 4.6)), 'and on top of it').toBe(true);
  });

  it('a column that straddles the whole canopy leaves both sides and the top', () => {
    const { pieces } = make([{ ...CANOPY, x0: 10, x1: 11.5 }]);
    const parts = pieces.shelter(column(10.75, 4)); // x 8.75 … 12.75 over a canopy 1.5 m wide
    expect(struck(parts, hero(9.2)), 'left').toBe(true);
    expect(struck(parts, hero(12.3)), 'right').toBe(true);
    expect(struck(parts, hero(10.75)), 'under').toBe(false);
    expect(parts.length).toBe(3);
  });

  it('a column that does not reach the canopy is left as it was', () => {
    const { pieces } = make();
    expect(pieces.shelter(column(30))).toEqual([column(30)]);
  });

  it('a column that ends below the top of the canopy (a geyser from the floor) is not stopped by it: nothing fell from above', () => {
    const { pieces } = make();
    const geyser: Rect = { x0: 11, x1: 13, y0: FLOOR, y1: 4 };
    expect(pieces.shelter(geyser)).toEqual([geyser]);
  });

  it('two canopies shelter two places, and the ground between them is open', () => {
    const { pieces } = make([CANOPY, { ...CANOPY, id: 'd', x0: 20, x1: 25 }]);
    expect(struck(pieces.shelter(column(12)), hero(12))).toBe(false);
    expect(struck(pieces.shelter(column(22)), hero(22))).toBe(false);
    expect(struck(pieces.shelter(column(17.5)), hero(17.5))).toBe(true);
  });
});

describe('the rocks wear it down', () => {
  it('each rock that falls on the canopy takes one hit from it, three in all; the third breaks it and the cover is gone', () => {
    const { pieces, hits } = make();
    for (const expectedHp of [2, 1, 0]) {
      pieces.crush(11, 13);
      expect(pieces.pieces[0]!.hp).toBe(expectedHp);
      expect(hits.at(-1)![0].hp, 'the event says what is left').toBe(expectedHp);
    }
    expect(pieces.live).toHaveLength(0);
    expect(struck(pieces.shelter(column(12)), hero(12)), 'under a broken canopy the rock falls').toBe(true);
  });

  it('a rock that falls beside it does nothing to it, one that falls on its edge takes a hit, and a broken canopy takes no more (no event)', () => {
    const { pieces, hits } = make();
    pieces.crush(4, 9.99);
    pieces.crush(15, 17);
    expect(hits).toHaveLength(0);
    pieces.crush(14.5, 16);
    expect(pieces.pieces[0]!.hp).toBe(2);
    pieces.crush(10, 15);
    pieces.crush(10, 15);
    expect(pieces.pieces[0]!.hp).toBe(0);
    const before = hits.length;
    pieces.crush(10, 15);
    expect(hits.length).toBe(before);
    expect(pieces.pieces[0]!.hp, 'never below nothing').toBe(0);
  });

  it('a wide fall takes a hit from every canopy under it, once each', () => {
    const { pieces } = make([CANOPY, { ...CANOPY, id: 'd', x0: 20, x1: 25 }]);
    pieces.crush(12, 22);
    expect(pieces.pieces.map((p) => p.hp)).toEqual([2, 2]);
  });

  it('says where the rock landed: on the top of the canopy, in the middle of what it covered', () => {
    const { pieces, hits } = make();
    pieces.crush(11, 13);
    const [, x, y] = hits[0]!;
    expect(x).toBeCloseTo(12, 6);
    expect(y).toBe(CANOPY.y1);
  });
});

describe('what the view reads', () => {
  it('a rock makes it flash — 1, fading to 0 over a fixed number of ticks — and the last one sets it broken', () => {
    const { pieces } = make([{ ...CANOPY, hp: 2 }]);
    const piece = pieces.pieces[0]!;
    expect([piece.kind, piece.view]).toEqual(['piece', { hit: 0, broken: false }]);
    pieces.crush(11, 13);
    expect(piece.view.hit).toBe(1);
    for (let i = 0; i < PIECE_HIT_TICKS; i++) piece.tick();
    expect(piece.view.hit).toBeCloseTo(0, 9);
    expect(piece.view.broken).toBe(false);
    pieces.crush(11, 13);
    expect(piece.view).toEqual({ hit: 1, broken: true });
  });
});

describe('the canopy as a ledge', () => {
  it('is a floor the hero can stand on and walk or jump up through from below (one-way), and is a floor no more when it breaks', () => {
    const { pieces, world } = make();
    const c = world.get('piece:c')!;
    expect([c.kind, c.enabled, c.tag]).toEqual(['oneway', true, 'piece']);
    expect(c.rect).toEqual({ x0: 10, y0: 4.2, x1: 15, y1: 4.6 });
    pieces.crush(11, 13);
    pieces.crush(11, 13);
    expect(world.get('piece:c')!.enabled, 'cracked: still a floor').toBe(true);
    pieces.crush(11, 13);
    expect(world.get('piece:c')!.enabled, 'broken: not a floor').toBe(false);
  });

  it('gives the view what it draws: how many rocks are left, the flash of the last one, whether it broke', () => {
    const { pieces } = make();
    pieces.crush(11, 13);
    const [c] = pieces.pieces;
    expect([c!.hp, c!.max, c!.rect]).toEqual([2, 3, CANOPY_RECT]);
    expect(c!.view).toEqual({ hit: 1, broken: false });
  });
});

const CANOPY_RECT = { x0: 10, y0: 4.2, x1: 15, y1: 4.6 };
