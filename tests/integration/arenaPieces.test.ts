import { describe, expect, it } from 'vitest';
import { ROOMS } from '@/content';
import { UPGRADES } from '@/content/upgrades';
import { Boss } from '@/enemies/boss/Boss';
import { driver, type Driver } from '../helpers/sim';
import { heldAt } from '../helpers/road';

/**
 * THE PILOT ARENA, IN THE REAL CHAMBER WITH THE REAL GUARDIAN (docs/PROMPT26-LOG.md F3.7). Two canopies of crystal hang 2.6 m over the floor of the Colossus's chamber; the rocks it brings down from the roof stop on them, and each rock cracks them.
 * The hero is held where the test says (the body is put back on the spot every tick, so that nothing the guardian does moves them) and is given back their life every tick, so that what is counted is each blow and not how many a hero survives:
 * what every `combat:hit` on them says is who struck (`colossus_rockfall`, the stomp's wave, a shard) and for how much.
 */
interface Rig {
  d: Driver;
  boss: Boss;
  rocks: number[];
  cracks: Array<{ tick: number; id: string; hp: number }>;
}

function chamber(seed = 1): Rig {
  const { abilities, flags } = heldAt('mn_arena');
  const d = driver({ room: ROOMS['mn_arena']!, entry: 'west', unlocked: abilities, seed, extra: { rooms: ROOMS, upgrades: UPGRADES, flags } });
  d.settle();
  d.teleport(12, 2); // the feet cross the line of the arena: the doors shut and the guardian wakes
  d.settle();
  d.step(2);
  const boss = d.session.entities.find((e): e is Boss => e instanceof Boss)!;
  const rig: Rig = { d, boss, rocks: [], cracks: [] };
  d.session.bus.on('combat:hit', (e) => {
    if (e.attackId === 'colossus_rockfall' && e.targetId === d.p.id) rig.rocks.push(d.session.now);
  });
  d.session.bus.on('piece:hit', (e) => void rig.cracks.push({ tick: d.session.now, id: e.id, hp: e.hp }));
  return rig;
}

/** Runs until `done`, holding the hero at (x, y) and giving them back their life each tick; returns the ticks it took (or `max`). */
function holdUntil(rig: Rig, x: number, y: number, done: () => boolean, max: number): number {
  const { d } = rig;
  for (let t = 0; t < max; t++) {
    const b = d.body;
    b.x = x;
    b.y = y;
    b.vx = 0;
    b.vy = 0;
    d.p.health.heal(99);
    d.step(1);
    if (done()) return t + 1;
  }
  return max;
}

const HP = ROOMS['mn_arena']!.pieces![0]!.hp;

describe('the chamber of the Colossus has its canopies', () => {
  it('two, whole (six hits each), 2.6 m over the floor, as ledges the hero can stand on', () => {
    const { d } = chamber();
    const pieces = d.session.pieces.pieces;
    expect(HP).toBe(6);
    expect(pieces.map((p) => [p.id, p.hp, p.max])).toEqual([['canopy_w', HP, HP], ['canopy_e', HP, HP]]);
    for (const p of pieces) {
      const c = d.session.collision.get(`piece:${p.id}`)!;
      expect([c.kind, c.enabled]).toEqual(['oneway', true]);
      expect(p.rect.y1 - 2, 'the floor is at y = 2').toBeCloseTo(2.6, 6);
    }
    d.teleport(32, 6);
    d.settle();
    expect(d.body.y, 'a hero who comes down on it stands on it').toBeCloseTo(4.6, 1);
  });

  it('are whole again every time the room is built: the fight begins with its cover', () => {
    const { d } = chamber();
    for (let i = 0; i < HP; i++) d.session.pieces.crush(30, 34);
    expect(d.session.pieces.pieces[0]!.hp).toBe(0);
    expect(d.session.collision.get('piece:canopy_w')!.enabled).toBe(false);
    d.session.loadRoom('mn_arena', 'west');
    expect(d.session.pieces.pieces.map((p) => p.hp)).toEqual([HP, HP]);
    expect(d.session.collision.get('piece:canopy_w')!.enabled).toBe(true);
  });
});

describe('the rocks of the Colossus against a hero under a canopy, on top of it, and in the open', () => {
  it('a hero under the canopy is not struck by a single rock while it stands; each rock cracks it; when it breaks, the next one that falls on them strikes', () => {
    const rig = chamber();
    const west = (): number => rig.d.session.pieces.pieces[0]!.hp;
    const ticks = holdUntil(rig, 32, 2, () => west() <= 0 && rig.rocks.length > 0, 24000);
    expect(west(), `the canopy broke under its rocks (${ticks} ticks)`).toBe(0);
    const broke = rig.cracks.find((c) => c.id === 'canopy_w' && c.hp === 0)!;
    expect(broke, 'and said so').toBeDefined();
    expect(rig.cracks.filter((c) => c.id === 'canopy_w').map((c) => c.hp), 'a crack at a time, down to nothing').toEqual(Array.from({ length: HP }, (_, i) => HP - 1 - i));
    expect(rig.rocks.length, 'then a rock struck the hero').toBeGreaterThan(0);
    expect(Math.min(...rig.rocks), 'and none did before the canopy had broken').toBeGreaterThanOrEqual(broke.tick);
  });

  it('a hero ON the canopy takes the rock, and the canopy still cracks under it', () => {
    const rig = chamber();
    holdUntil(rig, 32, 4.6, () => rig.rocks.length > 0 && rig.cracks.length > 0, 24000);
    expect(rig.rocks.length, 'the rock that fell on them').toBeGreaterThan(0);
    expect(rig.cracks.some((c) => c.id === 'canopy_w'), 'and on the canopy they stood on').toBe(true);
  });

  it('a hero in the open takes the rocks aimed at them, canopies or not elsewhere: the cover is the canopy, not the arena', () => {
    const rig = chamber();
    holdUntil(rig, 16, 2, () => rig.rocks.length >= 3, 24000);
    expect(rig.rocks.length, 'the rock aimed at them lands, once, again and again').toBeGreaterThanOrEqual(3);
    // (the other rocks of the attack fall where they like, canopies included: they wear down the cover nobody is using — that is part of the rule)
  });
});
