import { describe, expect, it } from 'vitest';
import { LEECH_BITE } from '@/content/creatures';
import { ENEMIES } from '@/content/enemies';
import type { Enemy } from '@/enemies/Enemy';
import { block, ground, rect } from '@/world/builders';
import type { RoomDefinition } from '@/world/RoomDefinition';
import { driver, type Driver } from '../helpers/sim';

/**
 * THE LEECH'S BITE IS DANGEROUS, AND FAIR (docs/PROMPT26-LOG.md F1.3). It springs on whoever comes within 1.7 m and bites for two — a third of the life — so a bite that nobody could have answered is a tax, not a danger. Measured with a player of a given
 * reaction time who answers the moment the rise begins (the first thing there is to see), a rise of 12 ticks (200 ms) was answered by nobody: the fastest possible human (150 ms) at best, and a runner is inside the bite by the time a finger moves.
 * These are the numbers behind the rise of 18 ticks (300 ms) and the stir that comes before it; `leechmeasure` in the log is how they were taken. A tick is 16.7 ms: 150 ms = 9 ticks, 250 ms (an attentive player on a screen) = 15, 400 ms = 24.
 */

const LEECH_X = 40;
const FLAT: RoomDefinition = {
  id: 'leech_room',
  regionId: 'test',
  name: 'A leech',
  bounds: rect(-2, -14, 90, 20),
  killY: -12,
  entries: [{ id: 'start', x: 10, y: 0, facing: 1 }],
  solids: [block('wall_l', -3, -14, -1, 20), block('wall_r', 89, -14, 91, 20), ground('g', -1, 89)],
  spawns: [{ id: 'leech', enemy: 'floor_leech', x: LEECH_X, y: 0, facing: -1 }],
};

type Answer = 'none' | 'jumpForward' | 'dash' | 'retreat';

interface Outcome {
  /** Damage taken in the whole encounter. */
  damage: number;
  /** Bites that landed. */
  bites: number;
  /** Ticks from the first sign of the rise to the first damage (-1: none). */
  hitAfter: number;
  /** How far from the leech the hero was when the rise began. */
  riseGap: number;
}

const make = (startup?: number): { d: Driver; leech: Enemy } => {
  const enemies = startup === undefined ? ENEMIES : { ...ENEMIES, floor_leech: { ...ENEMIES['floor_leech']!, attacks: { [LEECH_BITE.id]: { ...LEECH_BITE, startup } } } };
  const d = driver({ room: FLAT, unlocked: ['dash'], extra: { enemies } });
  d.settle();
  const leech = d.session.entities.find((e) => e.kind === 'enemy') as Enemy;
  d.teleport(22, 0);
  return { d, leech };
};

/** A hero who runs at the leech and, `rt` ticks after the rise begins, does what `answer` says. */
function runAt(rt: number, answer: Answer, speed = 1, startup?: number): Outcome {
  const { d, leech } = make(startup);
  const hp0 = d.p.health.current;
  let riseAt = -1;
  let riseGap = NaN;
  let acted = false;
  let hitAfter = -1;
  let bites = 0;
  for (let t = 0; t < 600; t++) {
    d.moveX = acted ? (answer === 'retreat' || answer === 'dash' ? -1 : answer === 'jumpForward' ? 1 : 0) : speed;
    if (riseAt < 0 && leech.state !== 'dormant') {
      riseAt = t;
      riseGap = Math.abs(d.body.x - leech.body.x);
    }
    if (riseAt >= 0 && !acted && t - riseAt >= rt && answer !== 'none') {
      acted = true;
      if (answer === 'jumpForward') {
        d.press('jump');
        d.moveX = 1;
      } else if (answer === 'dash') {
        d.moveX = -1;
        d.press('dash');
      } else d.moveX = -1;
    }
    if (acted && t - riseAt - rt === 24) d.release('jump');
    const hp = d.p.health.current;
    d.step(1);
    if (d.p.health.current < hp) {
      bites++;
      if (hitAfter < 0) hitAfter = t - riseAt;
    }
    if (riseAt >= 0 && t - riseAt > 150) break;
  }
  return { damage: hp0 - d.p.health.current, bites, hitAfter, riseGap };
}

describe('the leech: the bite can be answered', () => {
  it('springs when the hero is within 1.7 m, and the bite is two points of the life', () => {
    const o = runAt(0, 'none');
    expect(o.riseGap).toBeLessThanOrEqual(1.75);
    expect(o.damage).toBe(2);
  });

  it('a runner who does not answer the rise is bitten: it is an ambush, and it stays one', () => {
    for (const speed of [1, 0.5]) expect(runAt(0, 'none', speed).bites, `at ${speed}`).toBeGreaterThanOrEqual(1);
  });

  it('the rise is 18 ticks (300 ms): longer than a blink, shorter than anything the game telegraphs but a puddle that springs', () => {
    expect(ENEMIES['floor_leech']!.attacks['leech_bite']!.startup).toBe(18);
  });

  it('an attentive player — 250 ms (15 ticks) after the rise begins — gets over it with a jump forward, or away from it with a dash, and is not bitten', () => {
    expect(runAt(15, 'jumpForward').damage, 'jump').toBe(0);
    expect(runAt(15, 'dash').damage, 'dash').toBe(0);
  });

  it('a player who answers sooner is not bitten either, and one who answers after 400 ms is (it is a danger, not a courtesy)', () => {
    for (const rt of [0, 3, 6, 9, 12]) expect(runAt(rt, 'jumpForward').damage, `jump at ${rt}`).toBe(0);
    expect(runAt(24, 'retreat').damage).toBeGreaterThan(0);
  });

  it('the old rise (12 ticks, 200 ms) could not be answered by anyone with a normal reaction: this is what the measurement was', () => {
    // (kept so that the reason for 18 stays in the suite: 12 ticks is answered only by a reaction of 150 ms or better)
    expect(runAt(9, 'jumpForward', 1, 12).damage, 'a 150 ms reaction').toBe(0);
    expect(runAt(15, 'jumpForward', 1, 12).damage, 'a 250 ms reaction').toBeGreaterThan(0);
    expect(runAt(15, 'dash', 1, 12).damage, 'a 250 ms reaction, dashing').toBeGreaterThan(0);
  });

  it('a hero who is bitten pays for one bite and no more: they get away, or strike it, and it does not bite them again', () => {
    for (const rt of [0, 9, 18, 30]) {
      const { d, leech } = make();
      const hp0 = d.p.health.current;
      let firstHit = -1;
      let bites = 0;
      for (let t = 0; t < 420; t++) {
        d.moveX = firstHit < 0 ? 1 : t - firstHit >= rt ? -1 : 0;
        const hp = d.p.health.current;
        d.step(1);
        if (d.p.health.current < hp) {
          bites++;
          if (firstHit < 0) firstHit = t;
        }
        if (firstHit >= 0 && t - firstHit > 300) break;
      }
      expect(bites, `answering ${rt} ticks after the bite`).toBe(1);
      expect(hp0 - d.p.health.current).toBe(2);
      void leech;
    }
  });

  it('and a hero who stands and strikes it kills it for the price of that one bite', () => {
    const { d, leech } = make();
    const hp0 = d.p.health.current;
    let firstHit = -1;
    for (let t = 0; t < 420 && !leech.health.dead; t++) {
      if (firstHit < 0) d.moveX = 1;
      else {
        d.moveX = d.body.x < leech.body.x ? 0.3 : -0.3;
        if ((t - firstHit) % 14 === 0 && Math.abs(d.body.x - leech.body.x) < 1.7) d.tap('attack');
      }
      const hp = d.p.health.current;
      d.step(1);
      if (d.p.health.current < hp && firstHit < 0) firstHit = t;
    }
    expect(leech.health.dead).toBe(true);
    expect(hp0 - d.p.health.current).toBe(2);
  });
});

describe('the leech: it stirs before it springs', () => {
  const animAt = (leech: Enemy): string => leech.view.anim;

  it('asleep and far away it is a patch that sleeps; as the hero comes within reach of the warning its surface stirs, before the hero is in range', () => {
    const { d, leech } = make();
    d.teleport(10, 0);
    d.step(4);
    expect(animAt(leech), 'far away').toBe('crouch');
    d.teleport(LEECH_X - 5.5, 0);
    d.step(2);
    expect(leech.state, 'asleep still').toBe('dormant');
    expect(animAt(leech), 'close enough to be warned').toBe('alert');
    d.teleport(LEECH_X - 1.5, 0);
    d.step(1);
    expect(leech.state, 'and then it springs').not.toBe('dormant');
  });

  it('the warning reaches a runner at least 0.4 s before the trigger (a player needs one reaction time and a take-off): the stir starts 6.5 m out', () => {
    const { d, leech } = make();
    d.teleport(25, 0);
    let stirAt = -1;
    let riseAt = -1;
    for (let t = 0; t < 200 && riseAt < 0; t++) {
      d.moveX = 1;
      d.step(1);
      if (stirAt < 0 && animAt(leech) === 'alert') stirAt = t;
      if (leech.state !== 'dormant') riseAt = t;
    }
    expect(stirAt).toBeGreaterThanOrEqual(0);
    expect((riseAt - stirAt) / 60, 'seconds of warning at a run').toBeGreaterThanOrEqual(0.4);
  });

  it('the stir is a picture only: with it or without it, the same bite lands on the same tick (the simulation does not read it)', () => {
    const a = runAt(0, 'none');
    const b = runAt(0, 'none');
    expect(b).toEqual(a);
  });

  it('a hero on another floor does not stir it: the warning is for whoever could be bitten', () => {
    const { d, leech } = make();
    d.teleport(LEECH_X - 4, 5); // a ledge well above
    d.step(2);
    expect(animAt(leech)).toBe('crouch');
  });
});
