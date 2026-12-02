import type { Rect } from '@/core/math';
import type { CollisionWorld } from '@/world/collision';
import type { PieceDef } from '@/world/RoomDefinition';
import type { SimEntity } from './SimEntity';

/**
 * THE PIECES OF AN ARENA (docs/PROMPT26-LOG.md F3.7): things in the room that the guardian's attacks WEAR DOWN, and that stand between the hero and what falls. The first is the CRYSTAL CANOPY of the Colossus's chamber: a ledge the hero can stand on or
 * under; the rocks that the guardian brings down from the roof stop on it — a hero beneath it is not hit — and each rock that lands on it cracks it, until it breaks and the cover is gone. It is the arena's own rule and the fight's: a decision the
 * fight did not have (stand under cover, and spend it; stand away from it, and keep it for later) with real consequences (a column that would have hurt does not, a column that falls on the canopy's top still does).
 *
 * Plain data and plain rules, like every other system of the simulation: a piece is a box with life; the room lists them (`RoomDefinition.pieces`); the boss engine asks two things of them (`shelter`: which part of a falling column is still dangerous,
 * `crush`: something fell on this span) and the view reads them (the entities themselves: `ArenaPiece.view`). A piece is NOT persisted: the room is built again, and the pieces whole, every time it is entered — a fight begins with its cover.
 */
/** Ticks the flash of a rock that fell on a piece lasts. */
export const PIECE_HIT_TICKS = 14;

/** What the presentation (and a test) reads of a piece's life: where it is and how much of it is left. */
export interface PieceState {
  readonly id: string;
  readonly rect: Readonly<Rect>;
  readonly hp: number;
  readonly max: number;
}

/** What the view reads of a piece: the flash of the last rock (1 → 0 over `PIECE_HIT_TICKS`) and whether it has broken. */
export interface PieceViewState {
  hit: number;
  broken: boolean;
}

/**
 * One piece of the arena, as an entity: it lives with the room (the session spawns it when the room is built and the room's unloading takes it away), it has no rules of its own — `ArenaPieces` takes the rocks and decides what they do —, and the view
 * layer draws it from `hp` and `view`, as it draws a seal.
 */
export class ArenaPiece implements SimEntity, PieceState {
  readonly kind = 'piece';
  readonly expired = false;
  readonly rect: Readonly<Rect>;
  hp: number;
  readonly view: PieceViewState = { hit: 0, broken: false };

  constructor(
    readonly id: string,
    rect: Rect,
    readonly max: number,
  ) {
    this.rect = rect;
    this.hp = max;
  }

  /** A rock fell on it. */
  struck(): void {
    this.hp = Math.max(0, this.hp - 1);
    this.view.hit = 1;
    if (this.hp <= 0) this.view.broken = true;
  }

  tick(): void {
    if (this.view.hit > 0) this.view.hit = Math.max(0, this.view.hit - 1 / PIECE_HIT_TICKS);
  }
}

export interface PieceEvents {
  /** A rock fell on it: `piece.hp` is what is left (0 = it broke on this one). */
  hit(piece: PieceState, x: number, y: number): void;
}

export class ArenaPieces {
  private readonly all: ArenaPiece[] = [];

  constructor(
    defs: readonly PieceDef[],
    private readonly collision: CollisionWorld,
    private readonly events: PieceEvents,
  ) {
    for (const d of defs) {
      const rect = { x0: d.x0, y0: d.y0, x1: d.x1, y1: d.y1 };
      this.all.push(new ArenaPiece(d.id, rect, d.hp));
      // a canopy can be stood on, and walked or jumped up through from below (it never traps a jump): the ledges of the room are the same kind of thing
      this.collision.add({ id: `piece:${d.id}`, rect: { ...rect }, kind: 'oneway', enabled: true, tag: 'piece' });
    }
  }

  /** Every piece the room has, broken or not (the session spawns them as entities: the view draws what is left of them). */
  get pieces(): readonly ArenaPiece[] {
    return this.all;
  }

  /** The ones still standing. */
  get live(): readonly ArenaPiece[] {
    return this.all.filter((p) => p.hp > 0);
  }

  /**
   * What is still dangerous of a column that falls from above (a rectangle from the floor up): the part of it that is not under a piece. Under a canopy the rock has already been stopped, so the column is cut in three — the part to the left
   * of the canopy, the part to its right, and, over it, only what is above its top (a hero standing ON the canopy is hit). Pieces that are broken stop nothing.
   */
  shelter(column: Rect): Rect[] {
    let parts: Rect[] = [{ ...column }];
    for (const p of this.live) {
      const next: Rect[] = [];
      for (const r of parts) {
        if (r.x1 <= p.rect.x0 || r.x0 >= p.rect.x1 || r.y1 <= p.rect.y1) {
          next.push(r); // not over this piece at all (or the column ends below its top)
          continue;
        }
        if (r.x0 < p.rect.x0) next.push({ x0: r.x0, y0: r.y0, x1: p.rect.x0, y1: r.y1 });
        if (r.x1 > p.rect.x1) next.push({ x0: p.rect.x1, y0: r.y0, x1: r.x1, y1: r.y1 });
        next.push({ x0: Math.max(r.x0, p.rect.x0), y0: Math.max(r.y0, p.rect.y1), x1: Math.min(r.x1, p.rect.x1), y1: r.y1 });
      }
      parts = next;
    }
    return parts;
  }

  /** Something fell on the span `x0 … x1`: every piece under it takes one hit; the one that has none left breaks (it stops being a floor and stops being a roof). */
  crush(x0: number, x1: number): void {
    for (const p of this.live) {
      if (x1 <= p.rect.x0 || x0 >= p.rect.x1) continue;
      p.struck();
      if (p.hp <= 0) {
        const c = this.collision.get(`piece:${p.id}`);
        if (c) c.enabled = false;
      }
      this.events.hit(p, Math.max(x0, p.rect.x0) / 2 + Math.min(x1, p.rect.x1) / 2, p.rect.y1);
    }
  }
}
