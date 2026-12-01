import { describe, expect, it } from 'vitest';
import { FRAME_SLACK_MS, FrameCap } from '@/app/frameCap';
import { lcg } from '../../helpers/chaosStorage';

/** The timestamps of `seconds` of animation frames on a display of `hz`, with `jitter` ms of noise on each (the first is at 1000 ms). */
function stamps(hz: number, seconds: number, jitter = 0, seed = 7): number[] {
  const rnd = lcg(seed);
  const out: number[] = [];
  const n = Math.round(hz * seconds);
  for (let i = 0; i < n; i++) out.push(1000 + (i * 1000) / hz + (jitter ? (rnd() * 2 - 1) * jitter : 0));
  return out;
}

const run = (cap: FrameCap, times: number[]): boolean[] => times.map((t) => cap.admit(t));
const drawn = (flags: boolean[]): number => flags.filter(Boolean).length;

describe('the frame cap (docs/PROMPT26-LOG.md F2.4): how often the game draws, not how often it simulates', () => {
  it('at 60 it draws every frame, on any display', () => {
    for (const hz of [30, 60, 90, 120, 144]) expect(drawn(run(new FrameCap(60), stamps(hz, 5))), `${hz} Hz`).toBe(hz * 5);
  });

  it('at 30 on a 60 Hz display it draws every second frame, the first one included, and never two in a row', () => {
    const flags = run(new FrameCap(30), stamps(60, 10));
    expect(drawn(flags)).toBe(300);
    expect(flags[0]).toBe(true);
    for (let i = 1; i < flags.length; i++) expect(flags[i] && flags[i - 1], `frames ${i - 1} and ${i}`).toBe(false);
  });

  it('is thirty a second whatever the display divides by: 120, 144 and 240 Hz give 30 a second on average, with no drift', () => {
    for (const hz of [120, 144, 165, 240]) {
      const flags = run(new FrameCap(30), stamps(hz, 20));
      expect(Math.abs(drawn(flags) - 600), `${hz} Hz`).toBeLessThanOrEqual(1);
      // …and evenly: no stretch of one second draws fewer than 29 or more than 31
      const t = stamps(hz, 20);
      for (let from = 0; from + hz <= flags.length; from += Math.round(hz / 2)) {
        const inSecond = flags.slice(from, from + hz).filter(Boolean).length;
        expect(inSecond, `${hz} Hz from frame ${from} (${t[from]!.toFixed(0)} ms)`).toBeGreaterThanOrEqual(29);
        expect(inSecond, `${hz} Hz from frame ${from}`).toBeLessThanOrEqual(31);
      }
    }
  });

  it('never makes a slow game slower: a display at 30 Hz or below is drawn on every frame', () => {
    for (const hz of [30, 25, 24, 20, 10]) expect(drawn(run(new FrameCap(30), stamps(hz, 8))), `${hz} Hz`).toBe(hz * 8);
  });

  it('is steady in spite of the jitter of real timestamps (±3 ms): 30 a second, and never two frames in a row on a 60 Hz display', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const flags = run(new FrameCap(30), stamps(60, 20, 3, seed));
      expect(Math.abs(drawn(flags) - 600), `seed ${seed}`).toBeLessThanOrEqual(2);
      for (let i = 1; i < flags.length; i++) expect(flags[i] && flags[i - 1], `seed ${seed}: frames ${i - 1} and ${i}`).toBe(false);
    }
  });

  it('a frame that comes a little early is drawn rather than left for the next one (the slack is a few milliseconds, not a frame)', () => {
    const cap = new FrameCap(30);
    expect(cap.admit(0)).toBe(true); // owed again at 33.3
    expect(cap.admit(33.3 - FRAME_SLACK_MS + 0.1)).toBe(true);
    const other = new FrameCap(30);
    other.admit(0);
    expect(other.admit(33.3 - FRAME_SLACK_MS - 1)).toBe(false);
    expect(FRAME_SLACK_MS).toBeLessThan(1000 / 60 / 2 + 1); // (less than half a frame of the display most pages have)
  });

  it('after a pause — a page in the background, a frame that took a second — the next frame is drawn and the rhythm starts again from it', () => {
    const cap = new FrameCap(30);
    const before = run(cap, stamps(60, 1));
    expect(drawn(before)).toBe(30);
    const back = 1000 + 1000 + 5000; // five seconds later
    expect(cap.admit(back)).toBe(true);
    expect(cap.admit(back + 16.7)).toBe(false);
    expect(cap.admit(back + 33.4)).toBe(true);
    expect(cap.admit(back + 50)).toBe(false);
  });

  it('`reset()` makes the next frame a drawn one, and so does changing the rate', () => {
    const cap = new FrameCap(30);
    cap.admit(0);
    expect(cap.admit(16.7)).toBe(false);
    cap.reset();
    expect(cap.admit(33.4)).toBe(true);
    expect(cap.admit(50)).toBe(false);
    cap.rate = 60;
    expect(cap.admit(66.7)).toBe(true);
    expect(cap.admit(83.4)).toBe(true);
    cap.rate = 30;
    expect(cap.rate).toBe(30);
    expect(cap.admit(100)).toBe(true);
    expect(cap.admit(116.7)).toBe(false);
  });

  it('keeps the count of what it drew and what it let go, and a rate that is not one of the two is the default', () => {
    const cap = new FrameCap(30);
    run(cap, stamps(60, 2));
    expect(cap.counts).toEqual({ drawn: 60, skipped: 60 });
    const odd = new FrameCap(45 as never);
    expect(odd.rate).toBe(60);
  });
});
