import type { SyncVerdict } from './ports';

/**
 * WHAT TWO COPIES OF A SAVED GAME SAY ABOUT EACH OTHER (docs/MOBILE-READINESS.md §3.4): the one on this device and the one the cloud holds, and the point at which they last agreed (`base`: the revision the cloud gave, and the `savedAt` the local
 * copy had, the last time this device pulled or pushed). Pure, and the only part of cloud saves that can be written before there is a cloud — the rest is an adapter. The rule is the one a player would ask for:
 *
 *  - the two were written at the same instant, or neither has moved since they agreed → `same`;
 *  - only one side has moved since they agreed → that side is newer, and the other is brought up to it without asking anyone;
 *  - BOTH have moved (two devices played the same slot, one of them offline) → `diverged`: neither is "newer" and nobody picks for the player — the game shows both, with their time, room and playing time, and the player chooses; the one not chosen is kept
 *    as a backup copy, never thrown away.
 *
 * `savedAt` is only ever compared with the time the SAME device wrote at the last sync, and with the other copy for equality: the clocks of two devices disagree, so a later `savedAt` is never taken as proof that a save is newer when both sides have changed.
 * A device that has never synced has `NEVER_SYNCED` as its base: an empty local copy (`savedAt` 0) next to a cloud save is `remote-newer` (a new phone), and two played copies are `diverged` (the player decides which game is the real one).
 */
export interface SyncBase {
  /** The revision the cloud gave the copy at the last sync (`0`: never synced). */
  readonly revision: number;
  /** The `savedAt` of the local copy at that moment (`0`: it held nothing). */
  readonly savedAt: number;
}
export const NEVER_SYNCED: SyncBase = { revision: 0, savedAt: 0 };

export function syncVerdict(local: { readonly savedAt: number }, remote: { readonly savedAt: number; readonly revision: number }, base: SyncBase): SyncVerdict {
  if (local.savedAt === remote.savedAt) return 'same'; // written at the same instant: it is the same write (a push that went through and was not recorded, for one)
  const localMoved = local.savedAt !== base.savedAt;
  const remoteMoved = remote.revision !== base.revision;
  if (localMoved && remoteMoved) return 'diverged';
  if (remoteMoved) return 'remote-newer';
  if (localMoved) return 'local-newer';
  return 'same';
}
