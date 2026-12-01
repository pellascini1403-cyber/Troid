/**
 * HOW OFTEN THE GAME DRAWS (docs/PROMPT26-LOG.md F2.4): 60 pictures a second, or 30 — the battery saver. It is the player's choice (`SettingsData.frameRate`) and it changes how many pictures are made of the simulation, never the simulation:
 * that is a fixed 60 Hz stepper whatever the page draws (`GameLoop`, `FrameCap`).
 */
export type FrameRate = 60 | 30;

/** The rates offered, in the order shown. */
export const FRAME_RATES: readonly FrameRate[] = [60, 30];

export const DEFAULT_FRAME_RATE: FrameRate = 60;

/** Whatever was stored (or asked for) as a rate the game has: 30 is 30; anything else is the full rate. */
export const sanitizeFrameRate = (value: unknown): FrameRate => (value === 30 ? 30 : DEFAULT_FRAME_RATE);
