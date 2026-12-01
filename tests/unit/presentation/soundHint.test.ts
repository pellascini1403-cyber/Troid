import { describe, expect, it } from 'vitest';
import type { InputDevice } from '@/input/InputFrame';
import { SOUND_RETRY_MS, soundHintWanted, type SoundHintInput } from '@/presentation/soundHint';

/**
 * WHEN THE GAME SAYS WHY THERE IS NO SOUND (docs/PROMPT26-LOG.md F2.5): only to someone who plays with the pad, because only a pad is not a gesture the browser accepts; only while the sound is locked; and not to someone who turned the volume to nothing.
 */
const input = (over: Partial<SoundHintInput> = {}): SoundHintInput => ({ device: 'gamepad', engine: 'locked', master: 0.8, ...over });

describe('the line that says why there is no sound', () => {
  it('is wanted when the pad is the device in use, the sound is locked and the volume is up', () => {
    expect(soundHintWanted(input())).toBe(true);
  });

  it('is not wanted for a keyboard or a finger: their next press is the gesture that wakes the sound', () => {
    for (const device of ['keyboard', 'touch'] as InputDevice[]) expect(soundHintWanted(input({ device })), device).toBe(false);
  });

  it('is not wanted once the sound is awake, or when it is not coming at all (switched off, unsupported, closed)', () => {
    for (const engine of ['running', 'suspended', 'unsupported', 'closed', 'silent'] as const) expect(soundHintWanted(input({ engine })), engine).toBe(false);
  });

  it('is not wanted by someone who turned the general volume to nothing: that game is silent on purpose', () => {
    expect(soundHintWanted(input({ master: 0 }))).toBe(false);
    expect(soundHintWanted(input({ master: 0.01 }))).toBe(true);
  });

  it('the page asks the browser again about once a second and a half, not every frame', () => {
    expect(SOUND_RETRY_MS).toBeGreaterThanOrEqual(1000);
    expect(SOUND_RETRY_MS).toBeLessThanOrEqual(3000);
  });
});
