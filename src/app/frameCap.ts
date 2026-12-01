import { sanitizeFrameRate, type FrameRate } from '@/presentation/frameRate';

/** A frame that arrives this much (ms) before it is owed is drawn anyway: the timestamps of a display jitter by a millisecond or three, and a frame at 31 ms must not wait for the one at 48. */
export const FRAME_SLACK_MS = 4;

/**
 * THE FRAME CAP (docs/PROMPT26-LOG.md F2.4): how often the game DRAWS, which is nothing to do with how often it SIMULATES. The simulation is a fixed 60 Hz stepper fed by the real time of every animation frame (`GameLoop`), so a
 * page that draws every second frame still takes every one of its ticks — the hero runs as fast, a blow lasts as long, a telegraph gives as much warning —; what changes is how many pictures of those ticks are made. On a phone that
 * cannot hold 60 a second, or that gets hot doing it, half the pictures is half the GPU work and a steady 30 instead of an uneven 45.
 *
 * Pure (a function of the timestamps it is told about): `admit(now)` is asked once per animation frame and says whether to draw it. It keeps a schedule rather than "the time of the last drawn frame", so that the rate does not drift on a
 * display that does not divide by thirty: on 60 Hz every second frame is drawn, on 120 Hz every fourth, on 144 Hz four frames out of five-and-a-bit with the same thirty a second on average; a display that is itself slower than the
 * cap (a 24 Hz one, a device that is struggling) is drawn on every frame, the cap never makes a slow game slower.
 */
export class FrameCap {
  private due = Number.NEGATIVE_INFINITY;
  private interval = 0;
  private _rate: FrameRate = 60;
  private _drawn = 0;
  private _skipped = 0;

  constructor(rate: FrameRate = 60) {
    this.rate = rate;
  }

  get rate(): FrameRate {
    return this._rate;
  }
  set rate(rate: FrameRate) {
    this._rate = sanitizeFrameRate(rate);
    this.interval = this._rate === 30 ? 1000 / 30 : 0;
    this.due = Number.NEGATIVE_INFINITY; // the next frame is drawn, and the schedule starts from it
  }

  /** Frames drawn and frames let go since the cap was made (for the debug state and the tests). */
  get counts(): { drawn: number; skipped: number } {
    return { drawn: this._drawn, skipped: this._skipped };
  }

  /** Forget the schedule (the page came back from the background, the clock was reset): the next frame is drawn. */
  reset(): void {
    this.due = Number.NEGATIVE_INFINITY;
  }

  /** One animation frame at `now` (ms): is it to be drawn? */
  admit(now: number): boolean {
    if (this.interval === 0) {
      this._drawn++;
      return true;
    }
    if (now < this.due - FRAME_SLACK_MS) {
      this._skipped++;
      return false;
    }
    // the next one is owed an interval after the one that was owed, unless this one is later than that by a whole interval (a pause, a slow stretch, the first frame): then an interval after now
    this.due = now - this.due > this.interval ? now + this.interval : this.due + this.interval;
    this._drawn++;
    return true;
  }
}
