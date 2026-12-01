import { describe, expect, it } from 'vitest';
import { ROOMS } from '@/content';
import type { Enemy } from '@/enemies/Enemy';
import { block, ground, rect } from '@/world/builders';
import type { RoomDefinition } from '@/world/RoomDefinition';
import { driver, type Driver } from '../helpers/sim';

/**
 * A CREATURE DOES NOT JUMP OR ROLL OFF A LEDGE ON ITS OWN (docs/PROMPT26-LOG.md, F1.1). The scripted playthrough (`fullrun`) logs `"<creature>" fell out of "<room>" and was put back where it was placed`: the safety net
 * of `GameSession.rescueFallenGuardians`, which brings a creature that left the world back to where it was placed. Traced tick by tick (31 falls of eight creatures in one run), most were NOT a blow that threw
 * one over a ledge — the case the net is for — but the creature's own doing: a Mire Toad that leaps at a hero across a pit and lands in it, the same toad again every two seconds for as long as the hero stands
 * there; a Shardling that rolls off the end of its platform. Both commit to a path without asking whether there is ground where it ends.
 */

const GAP_ROOM = (gap: number, spawns: RoomDefinition['spawns']): RoomDefinition => ({
  id: 'gap_room',
  regionId: 'test',
  name: 'A gap',
  bounds: rect(-2, -14, 90, 20),
  killY: -12,
  entries: [{ id: 'start', x: 4, y: 0, facing: 1 }],
  solids: [
    block('wall_l', -3, -14, -1, 20),
    block('wall_r', 89, -14, 91, 20),
    ground('g_a', -1, 22), // the creature's side…
    ground('g_b', 22 + gap, 89), // …and the other one, across a pit with no floor
  ],
  spawns,
});

const make = (room: RoomDefinition): Driver => {
  const d = driver({ room });
  d.session.godMode = true; // the point is where the creature goes, not the hero's life
  d.settle();
  return d;
};
const foe = (d: Driver): Enemy => d.session.entities.find((e) => e.kind === 'enemy') as Enemy;

/** Steps `ticks` ticks and says how low the creature went and whether it was ever put back (a sudden return to where it was placed). */
function watch(d: Driver, e: Enemy, ticks: number): { lowest: number; states: Set<string>; farthest: number } {
  let lowest = Infinity;
  let farthest = e.body.x;
  const states = new Set<string>();
  for (let i = 0; i < ticks; i++) {
    d.step(1);
    lowest = Math.min(lowest, e.body.y);
    farthest = Math.max(farthest, e.body.x);
    states.add(e.state);
  }
  return { lowest, states, farthest };
}

describe('a Mire Toad (docs/PROMPT26-LOG.md F1.1)', () => {
  it('does not leap at a hero it cannot reach: across a pit it cannot clear it watches from the edge, and stays on its ground', () => {
    const d = make(GAP_ROOM(7, [{ id: 'toad', enemy: 'mire_toad', x: 20.5, y: 0, facing: 1 }]));
    const e = foe(d);
    d.teleport(30, 0); // 9.5 m away, in sight, on the other side of 7 m of nothing (its leap is 6.5: it would come down in the pit)
    const w = watch(d, e, 1500);
    expect(w.lowest, 'it never left the ground (a pit is 12 m deep)').toBeGreaterThan(-0.5);
    expect(w.states.has('alert'), 'it saw the hero').toBe(true);
    expect(w.states.has('leap'), 'and it did not jump into the pit').toBe(false);
    expect(w.farthest, 'it stayed on its own side').toBeLessThan(22.5);
  });

  it('still crosses a pit it can leap: the same toad, a gap of 4 m, lands on the other side and shakes the ground there', () => {
    const d = make(GAP_ROOM(4, [{ id: 'toad', enemy: 'mire_toad', x: 19, y: 0, facing: 1 }]));
    const e = foe(d);
    d.teleport(30, 0);
    const w = watch(d, e, 900);
    expect(w.states.has('leap'), 'it leapt').toBe(true);
    expect(w.farthest, 'and came down on the other side').toBeGreaterThan(26);
    expect(w.lowest, 'without ever falling').toBeGreaterThan(-0.5);
  });

  it('hops along a patch that is only a few metres wide for as long as it likes without hopping off it', () => {
    const room: RoomDefinition = {
      ...GAP_ROOM(8, [{ id: 'toad', enemy: 'mire_toad', x: 11.5, y: 0, facing: 1 }]),
      solids: [block('wall_l', -3, -14, -1, 20), block('wall_r', 89, -14, 91, 20), ground('start', -1, 6), ground('island', 10, 13), ground('far', 40, 89)],
    };
    const d = make(room);
    const e = foe(d);
    d.teleport(2, 0); // far out of its sight
    const w = watch(d, e, 6000);
    expect(w.lowest, 'it hopped for a hundred seconds and stayed on the island').toBeGreaterThan(-0.5);
  });
});

describe('a Shardling (docs/PROMPT26-LOG.md F1.1)', () => {
  it('does not roll off the end of its ground at a hero across a pit: it rolls up to the ledge and no farther', () => {
    const d = make(GAP_ROOM(4, [{ id: 'shard', enemy: 'shardling', x: 17, y: 0, facing: 1 }]));
    const e = foe(d);
    d.teleport(27, 0); // 5 m from the ledge, across 4 m of nothing: inside its roll range
    const w = watch(d, e, 1500);
    expect(w.lowest, 'it never left the ground').toBeGreaterThan(-0.5);
    expect(w.farthest, 'it stayed on its own side').toBeLessThan(22.5);
  });

  it('still rolls at a hero on its own ground (the blow it is known for, and the wall it bounces off)', () => {
    const d = make(GAP_ROOM(4, [{ id: 'shard', enemy: 'shardling', x: 10, y: 0, facing: 1 }]));
    const e = foe(d);
    d.teleport(15.5, 0);
    const w = watch(d, e, 600);
    expect(w.states.has('curl'), 'it curled').toBe(true);
    expect(w.states.has('roll'), 'and rolled').toBe(true);
    expect(w.lowest).toBeGreaterThan(-0.5);
  });
});

describe('in the rooms where the playthrough saw them fall', () => {
  // where the hero stood when the creatures fell: a scan of every room of the world (every surface, three spots on each, two seeds, 500 ticks) found these three pairs and no other creature that falls by itself
  const CASES: Array<{ room: string; hero: [number, number]; what: string }> = [
    { room: 'mr_edge', hero: [32.7, 2], what: 'the toads of the edge of the mire leapt at a hero across a pit and landed in it' },
    { room: 'mr_mangrove', hero: [32.4, 13], what: 'the toad of the mangrove leapt at a hero on the ledge above its pits and landed in them' },
    { room: 'mn_rails', hero: [14.2, 3], what: 'the shardlings of the rails rolled off the end of their ground' },
  ];
  for (const c of CASES) {
    it(`${c.room}: ${c.what}, and now none does`, () => {
      const room = ROOMS[c.room]!;
      const d = driver({ room, unlocked: ['dash'] });
      d.session.godMode = true;
      d.settle();
      d.teleport(c.hero[0], c.hero[1]);
      const killY = room.killY ?? room.bounds.y0 - 10;
      let lowest = Infinity;
      for (let i = 0; i < 1800; i++) {
        d.step(1);
        for (const e of d.session.entities) if (e.kind === 'enemy') lowest = Math.min(lowest, (e as Enemy).body.y);
      }
      expect(lowest, `no creature went below ${killY + 6} (the net that brings one back is at ${killY})`).toBeGreaterThan(killY + 6);
    });
  }
});
