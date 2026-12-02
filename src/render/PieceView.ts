import { Container, Graphics } from 'pixi.js';
import { PALETTE } from '@/presentation/palette';
import { viewY } from '@/presentation/worldTransform';
import type { EntityView } from './EntityViews';

/** The part of a piece of the arena the view needs (a structural type: the view never imports the entity class). */
export interface PieceLike {
  readonly rect: { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number };
  readonly hp: number;
  readonly max: number;
  readonly view: { readonly hit: number; readonly broken: boolean };
}

/** How long (s) the pieces of a canopy that broke take to fall and fade. */
const SHARD_SECONDS = 0.9;
const SHARDS = 9;
/** m/s². */
const GRAVITY = 16;

/** A number in [0, 1) that is always the same for the same `i` and `salt`: the look of a canopy is the same every time it is drawn. */
const unit = (i: number, salt: number): number => {
  const v = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

/**
 * THE CANOPY OF CRYSTAL (docs/PROMPT26-LOG.md F3.7): a ledge of pale crystal with teeth hanging under it and a light on its underside, a few metres over the floor of the Colossus's chamber. It is drawn from what the piece says —
 * how many rocks it has left (`hp`: cracks that grow as the number falls), the flash of the last one (`view.hit`), whether it has broken (`view.broken`: it falls to pieces) — and decides nothing. A hand-drawn shape in the colours of the world
 * (`worldHaze`, `worldGlow`, `energyGlow`), made of a handful of `Graphics`: no art file, a few draw calls.
 */
export class PieceView implements EntityView {
  readonly root = new Container({ label: 'piece' });
  private readonly light = new Graphics();
  private readonly teeth = new Graphics();
  private readonly body = new Graphics();
  private readonly cracks = new Graphics();
  private readonly flash = new Graphics();
  private readonly shards = new Container();
  private readonly w: number;
  private readonly h: number;
  private cracked = -1;
  private fallen = -1;
  private clock = 0;
  private shardList: Array<{ g: Graphics; x: number; y: number; vx: number; vy: number; spin: number }> = [];

  constructor(private readonly piece: PieceLike) {
    const r = piece.rect;
    this.w = r.x1 - r.x0;
    this.h = r.y1 - r.y0;
    this.root.position.set(r.x0, viewY(r.y1));
    this.drawBody();
    this.light.blendMode = 'add';
    this.flash.blendMode = 'add';
    this.flash.alpha = 0;
    this.root.addChild(this.light, this.teeth, this.body, this.cracks, this.flash, this.shards);
  }

  private slab(): number[] {
    const bevel = Math.min(0.3, this.w / 4);
    return [0, 0, this.w, 0, this.w - bevel, this.h, bevel, this.h];
  }

  private drawBody(): void {
    const { w, h } = this;
    // the light on its underside: the glow of crystal, wider than the slab. Several ellipses each a little smaller than the last, so that the light has no edge (added together they are a soft fall-off)
    for (let i = 0; i < 6; i++) this.light.ellipse(w / 2, h + 0.5 - i * 0.05, w * (0.64 - i * 0.075), 0.85 - i * 0.1).fill({ color: i < 4 ? PALETTE.energyGlow : PALETTE.whiteHot, alpha: 0.035 });
    // the teeth that hang from it
    const n = Math.max(3, Math.round(w / 0.9));
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) * w) / n + (unit(i, 1) - 0.5) * 0.3;
      const len = 0.2 + unit(i, 2) * 0.3; // short: they hang a hand's width, they do not reach the head of a hero standing under them
      const half = 0.12 + unit(i, 3) * 0.08;
      this.teeth.poly([x - half, h - 0.02, x + half, h - 0.02, x + (unit(i, 4) - 0.5) * 0.1, h + len]).fill({ color: PALETTE.worldGlow, alpha: 0.92 }).stroke({ width: 0.03, color: PALETTE.whiteHot, alpha: 0.5 });
    }
    // the slab
    this.body.poly(this.slab()).fill({ color: PALETTE.worldHaze, alpha: 0.97 }).stroke({ width: 0.05, color: PALETTE.worldGlow, alpha: 0.95 });
    this.body.moveTo(0.05, 0.03).lineTo(w - 0.05, 0.03).stroke({ width: 0.05, color: PALETTE.whiteHot, alpha: 0.75 });
    this.body.moveTo(w * 0.18, h * 0.55).lineTo(w * 0.42, h * 0.3).lineTo(w * 0.68, h * 0.6).stroke({ width: 0.025, color: PALETTE.whiteHot, alpha: 0.35 });
    // what the flash of a rock is made of: the slab again, in light
    this.flash.poly(this.slab()).fill({ color: PALETTE.whiteHot, alpha: 1 });
  }

  /** The cracks the canopy has by now: more as there are fewer rocks left in it. */
  private drawCracks(hp: number): void {
    this.cracks.clear();
    const share = 1 - hp / this.piece.max;
    const n = Math.min(5, Math.ceil(share * 5));
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.6) * this.w) / 5 + (unit(i, 7) - 0.5) * 0.5;
      this.cracks
        .moveTo(x, 0)
        .lineTo(x + (unit(i, 8) - 0.5) * 0.35, this.h * 0.45)
        .lineTo(x + (unit(i, 9) - 0.5) * 0.5, this.h)
        .stroke({ width: 0.035, color: PALETTE.worldDusk, alpha: 0.85 });
    }
  }

  private breakUp(): void {
    for (let i = 0; i < SHARDS; i++) {
      const g = new Graphics();
      const s = 0.18 + unit(i, 11) * 0.22;
      g.poly([-s, -s * 0.4, s, -s * 0.2, s * 0.2, s * 0.9]).fill({ color: PALETTE.worldHaze, alpha: 0.95 }).stroke({ width: 0.03, color: PALETTE.worldGlow, alpha: 0.9 });
      const x = ((i + 0.5) * this.w) / SHARDS;
      g.position.set(x, this.h / 2);
      this.shards.addChild(g);
      this.shardList.push({ g, x, y: this.h / 2, vx: (unit(i, 12) - 0.5) * 3.2, vy: -1.4 - unit(i, 13) * 1.4, spin: (unit(i, 14) - 0.5) * 9 });
    }
  }

  sync(_alpha: number, dt: number): void {
    const { hp, view } = this.piece;
    this.clock += dt;
    if (hp !== this.cracked && !view.broken) {
      this.cracked = hp;
      this.drawCracks(hp);
    }
    if (view.broken) {
      if (this.fallen < 0) {
        this.fallen = 0;
        this.body.visible = this.teeth.visible = this.cracks.visible = this.light.visible = false;
        this.breakUp();
      }
      this.fallen += dt;
      const fade = Math.max(0, 1 - this.fallen / SHARD_SECONDS);
      for (const s of this.shardList) {
        s.vy += GRAVITY * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.g.position.set(s.x, s.y);
        s.g.rotation += s.spin * dt;
        s.g.alpha = fade;
      }
      this.flash.visible = false; // the slab is gone: its flash would be a ghost of it over the pieces
      this.root.visible = this.fallen < SHARD_SECONDS;
      return;
    }
    // a rock that has just fallen on it: a flash, and the slab jolts
    this.flash.alpha = view.hit * 0.7;
    this.root.y = viewY(this.piece.rect.y1) + Math.sin(this.clock * 70) * 0.05 * view.hit;
    // the light under it breathes, a little
    this.light.alpha = 0.85 + 0.15 * Math.sin(this.clock * 1.7 + this.piece.rect.x0);
  }

  destroy(): void {
    this.root.destroy({ children: true });
  }
}
