/**
 * WHEN THE GAME TELLS THE PLAYER THAT IT IS NOT MAKING SOUND, AND WHY (docs/PROMPT26-LOG.md F2.5). A browser lets a page make sound only after a gesture of the person — a key, a click, a tap — and it does not count a button of a gamepad as
 * one. Someone who plays with the pad alone (the page opened, the pad picked up) hears nothing until they touch the keyboard or the screen, and nothing in the game says so: it looks like a game with no sound. The game tries to wake the sound
 * itself whenever the pad is the device in use (in a browser that does count a pad, that is the end of it) and, while it is still locked, says in a line what to do.
 *
 * Only for the pad: a keyboard or a finger is the gesture that wakes the sound, so for them it is already awake — or is the moment after their next press.
 */
export interface SoundHintInput {
  /** The device the player used last (the names of `InputDevice`: this module may not import the input layer). */
  device: 'keyboard' | 'touch' | 'gamepad';
  /** The state of the sound engine, or `silent` when the page makes no sound at all (`?audio=off`, no files). */
  engine: 'locked' | 'running' | 'suspended' | 'unsupported' | 'closed' | 'silent';
  /** The general volume the player chose (0 … 1): a game they turned down to nothing is silent on purpose. */
  master: number;
}

export const soundHintWanted = (i: SoundHintInput): boolean => i.device === 'gamepad' && i.engine === 'locked' && i.master > 0;

/** How often (ms) the page asks the browser again to wake the sound while the pad is in use and the sound is still locked: a cheap call that the browser answers with a refusal, not worth making sixty times a second. */
export const SOUND_RETRY_MS = 1500;
