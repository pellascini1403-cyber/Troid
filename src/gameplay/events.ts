import type { BottleChange } from '@/abilities/BottleSet';
import type { CardChange } from '@/abilities/CardLoadout';
import type { MagicChange } from '@/abilities/Magic';
import type { CombatEvents } from '@/combat/CombatSystem';
import type { InteractionNotice } from '@/interaction/InteractionSystem';
import type { SimEntity } from './SimEntity';

/**
 * Catalogue of simulation events. The simulation EMITS these; HUD, VFX, audio, camera and analytics LISTEN.
 * Nothing in the simulation ever calls into a view: this file is the whole contract.
 *
 * Convention: `<subject>:<pastTenseVerb>`. Payloads are plain data (the entity lifecycle events carry the entity
 * itself so views can bind to its `view` state; never put a mesh or DOM node in a payload).
 */
export interface GameEvents extends CombatEvents {
  'player:jumped': { x: number; y: number; air: boolean };
  'player:landed': { x: number; y: number; impact: number };
  /** The Ground Slam hit the ground: the shockwave leaves from `(x, y)`; `shake` is the camera's share of it. */
  'player:slammed': { x: number; y: number; shake: number };
  /** A footstep: the hero covered one stride of ground at the pace the animation shows (a stride is a step of the walk, a longer one of the run, a short one crouched). `speed` is how fast they go (m/s). */
  'player:stepped': { x: number; y: number; speed: number; crouch: boolean };
  'player:dashed': { x: number; y: number; facing: 1 | -1; air: boolean };
  'player:dashEnded': { x: number; y: number };
  'player:attacked': { attackId: string; x: number; y: number; facing: 1 | -1; air: boolean; combo: number };
  /** The first ACTIVE tick of an attack: the hitbox exists from now on (`rect` is where, in world space). */
  'player:attackActive': { attackId: string; x: number; y: number; facing: 1 | -1; air: boolean; combo: number; rect: { x0: number; y0: number; x1: number; y1: number } };
  'player:hurt': { x: number; y: number; damage: number; direction: 1 | -1 };
  'player:died': { x: number; y: number };
  /** The player's health reached 0: the defeat flow starts (docs/GAME-SPEC-2D.md §9.2). */
  'death:started': { x: number; y: number };
  /** The fade to black begins and lasts `ticks` simulation ticks. */
  'death:fadeOut': { ticks: number };
  /** The player is back (room reloaded at the respawn point, health full); `entryId` is where. */
  'death:respawned': { roomId: string; entryId: string };
  /** The fade back in begins and lasts `ticks` simulation ticks. */
  'death:fadeIn': { ticks: number };
  /** A room was (re)built: views rebuild their scenery and cut the camera. */
  'room:loaded': { roomId: string; entryId: string };
  /** The room transition starts (the player touched an exit that leads somewhere): `ticks` is its whole length, fade out + black + fade in. */
  'transition:started': { from: string; exitId: string; to: { room: string; entry: string }; ticks: number };
  /** The fade to black on the room being left begins and lasts `ticks` simulation ticks. */
  'transition:fadeOut': { ticks: number };
  /** The fade back in on the new room begins and lasts `ticks` simulation ticks. */
  'transition:fadeIn': { ticks: number };
  /** The player has control again, in the room the transition led to. */
  'transition:finished': { room: string; entry: string };
  /** A transition that had started did not finish: the player went down (`death`) or a room was loaded by hand (`reload`). */
  'transition:cancelled': { reason: 'death' | 'reload' };
  /** The room is about to be unloaded because the player walked out of it (the last moment to save what belongs to it). */
  'room:exiting': { roomId: string; exitId: string; to: { room: string; entry: string } };
  /** A hazard of the room (spikes, lava) hurt the hero: a confirmed hit, not a touch during the i-frames that follow one. `x, y` is where. */
  'hazard:hit': { roomId: string; hazardId: string; kind: string; damage: number; x: number; y: number };
  /** A boss woke (the hero stepped into its arena): the session raises the fight flag and closes the doors. */
  'boss:started': { id: string; defId: string; nameKey: string; health: number; maxHealth: number; x: number; y: number };
  /** A boss's attack lands (its hitbox exists from now on): `x, y` is where — the ink erupting at each mark of the rain, the boss itself for the charge. */
  'boss:strike': { id: string; defId: string; attack: string; x: number; y: number; w: number };
  /** A boss entered its second phase (enraged). */
  'boss:phase': { id: string; defId: string; phase: number; x: number; y: number };
  /** A boss fell (its `actor:died` is what sets the defeat flag; this is the event the interface listens to). */
  'boss:defeated': { id: string; defId: string; x: number; y: number };
  /** A seal turned a blow away (the sword, or any attack it does not accept): `x, y` is where it landed, `direction` the way the blow was going, `shake` the strength of the jolt. */
  /** A rock fell on a piece of the arena (F3.7): `hp` is what is left of it (0: it broke on this one), `x, y` where it landed. */
  'piece:hit': { id: string; x: number; y: number; hp: number; max: number };
  'seal:rejected': { id: string; attackId: string; x: number; y: number; direction: 1 | -1; shake: number };
  /** The hero rested at a checkpoint: it is where they come back after a defeat now. `x, y` is where they stand (the effect plays there). */
  'checkpoint:set': { room: string; entry: string; x: number; y: number };
  /** The player walked into a room through a connection (`room:loaded` also fires for a respawn or a debug load; this one does not). */
  'room:entered': { roomId: string; entryId: string; from: string };
  /** An enemy noticed the player (audio cue, camera nudge…). */
  'enemy:alerted': { id: string; defId: string; x: number; y: number };
  /** An enemy begins the wind-up of an attack: `ticks` ticks until the blow (the VFX layer draws the warning). `attack` is which one (its id: `slime_lunge`, `warden_charge`, `warden_rain`), for the warning a sound makes of it. */
  'enemy:telegraph': { id: string; defId: string; x: number; y: number; facing: 1 | -1; ticks: number; attack?: string };
  /** An enemy's attack BEGINS (its blow is in the air from now on: the lunge of a slime). The bosses raise `boss:strike` instead. */
  'enemy:struck': { id: string; defId: string; x: number; y: number; facing: 1 | -1; attack: string };
  /** A blow was turned away by an enemy's shield or shell (nothing was hurt). `(x, y)` is where it landed; `shake` is the camera's share. */
  'enemy:blocked': { id: string; defId: string; x: number; y: number; direction: 1 | -1; attackId: string; shake: number };
  /** An enemy's shot ended: on the hero, on a wall, or at the end of its flight. */
  'enemyshot:ended': { id: string; x: number; y: number; reason: 'hit' | 'wall' | 'range' | 'edge' };
  /** A world flag was set / cleared (progression memory: defeated guardians, opened doors). */
  'flag:set': { flag: string };
  'flag:cleared': { flag: string };
  /** A gate of the room opened or closed (views fade the door; `open` is its new state). */
  'gate:changed': { roomId: string; gateId: string; open: boolean };
  /** The player touched a way out of the room. Once per exit per room build. */
  'exit:reached': { roomId: string; exitId: string; to?: { room: string; entry: string } };
  /** The hero walked out of the world through a way out marked `end`: the adventure is over (the flag `completed:adventure` is already set). Once per such exit per room build. */
  'adventure:ended': { roomId: string; exitId: string };
  /** A cast BEGAN: the hero gathers the skill's power for `ticks` ticks at `(x, y)` — where the projectile will leave from. Nothing is paid yet (the cost is taken at the release) and a hit during the preparation ends the cast without it: this only tells the light to gather. */
  'skill:castStarted': { skillId: string; x: number; y: number; facing: 1 | -1; ticks: number };
  /** A skill was cast: the cost was paid and its effect released at `(x, y)`. */
  'skill:cast': { skillId: string; x: number; y: number; facing: 1 | -1; cost: number };
  /** A cast was refused. `noMagic` is the one the interface answers (the bar and the card shake, a "denied" sound). */
  'skill:denied': { skillId: string; reason: 'noMagic' };
  /** A projectile ended: on what it hit, on a wall, or at the end of its range. */
  'projectile:ended': { id: string; skillId: string; x: number; y: number; facing: 1 | -1; reason: 'hit' | 'wall' | 'range' };
  /** The magic bar changed: spent (exactly), regained (about once per unit), refilled. */
  'magic:changed': MagicChange;
  /** A bottle was drunk, started or finished recharging, was added or refilled. `state` lists every slot afterwards. */
  'bottle:changed': BottleChange & { states: string[] };
  /** The hero began drinking: `ticks` ticks of channel, standing still. The effect lands on the last one. */
  'bottle:drinkStarted': { slot: number; x: number; y: number; ticks: number };
  /** The channel ended: the bottle is spent and its effect landed (`healed` = points of life actually restored). */
  'bottle:drunk': { slot: number; healed: number; x: number; y: number };
  /** The channel was broken before its end (a hit, losing the ground, nothing left to heal): nothing was spent. */
  'bottle:interrupted': { slot: number; reason: 'hit' | 'air' | 'full' };
  /** A request to drink was refused: no bottle is ready (`none`) or the life is already full (`full`). The interface answers (the bottles shake). */
  'bottle:denied': { reason: 'none' | 'full' };
  /** A card was acquired, equipped or taken off. */
  'card:changed': CardChange;
  /** An interactable got the icon (the player is in reach and it is available): `x, y` is where the icon floats. */
  'interaction:available': InteractionNotice;
  'interaction:lost': { id: string };
  /** The player interacted: the object's actions ran. */
  'interaction:performed': InteractionNotice;
  'ability:unlocked': { id: string };
  'ability:locked': { id: string };
  'entity:spawned': { entity: SimEntity };
  'entity:despawned': { entity: SimEntity };
}
