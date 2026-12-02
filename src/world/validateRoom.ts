import { overlaps, type Rect } from '@/core/math';
import { MAX_INTERACT_LOCK } from '@/interaction/Interactable';
import type { RoomDefinition } from './RoomDefinition';

/**
 * Referential and physical integrity of a room (docs/ARCHITECTURE-2D.md §5.11: `validateContent()` runs at start-up and
 * in tests). A room is data, and data lies in quiet ways: an enemy id that does not exist, a gate that points at a solid
 * that was renamed, an entrance buried in a wall. Each one would otherwise show up as a crash or a soft-lock in the middle
 * of a playthrough; here each is a one-line message naming the room and the thing.
 */
export interface RoomIssue {
  room: string;
  /** Stable machine-readable id of the rule that failed. */
  code: string;
  message: string;
}

export interface RoomRefs {
  /** The enemy definitions spawns may name (their body sizes are needed to check they fit where they are put, and their archetype to know whether they stand on a floor, fly, or hang from a roof). */
  enemies: Readonly<Record<string, { body: { halfWidth: number; height: number }; ai?: { archetype: string } }>>;
  /** Flags that something outside the room sets (a pickup in another room): a gate may open with them. */
  externalFlags?: ReadonlySet<string>;
  /** The player's standing body (default 0.35 × 1.7 m). */
  player?: { halfWidth: number; height: number };
  /** The ids of the cards and of the bottles an interactable may hand out (when given, an unknown one is an issue). */
  cards?: ReadonlySet<string>;
  bottles?: ReadonlySet<string>;
  /** The ids of the abilities an interactable may teach (when given, an unknown one is an issue). */
  abilities?: ReadonlySet<string>;
  /** The guardians a room may place as a boss, with the body they stand with (when given, an unknown one is an issue). */
  bosses?: Readonly<Record<string, { body: { halfWidth: number; height: number } }>>;
}

const SUPPORT_TOLERANCE = 0.05;
/** The archetypes that fly: nothing has to be under them. A bat is one of them and hangs from a roof, so it has to have one over its head. */
const AIRBORNE = new Set(['bat', 'wisp', 'piston']);
/** How far above a bat's head the roof it hangs from may be, metres. */
const PERCH_REACH = 0.6;
/** Flags that begin with this are volatile — a door that closed for a fight — and no save keeps them (the same prefix `gameplay/progress.ts` filters on). */
const VOLATILE = '~';
/** How far, in metres, the entry a shrine rests at may be from the shrine itself. */
const MAX_CHECKPOINT_DISTANCE = 3;

export function validateRoom(room: RoomDefinition, refs: RoomRefs): RoomIssue[] {
  const issues: RoomIssue[] = [];
  const add = (code: string, message: string): void => {
    issues.push({ room: room.id, code, message: `[${room.id}] ${message}` });
  };
  const player = refs.player ?? { halfWidth: 0.35, height: 1.7 };

  const validRect = (r: Rect): boolean => [r.x0, r.y0, r.x1, r.y1].every(Number.isFinite) && r.x0 < r.x1 && r.y0 < r.y1;
  const holds = (outer: Rect, inner: Rect): boolean => outer.x0 <= inner.x0 && outer.y0 <= inner.y0 && outer.x1 >= inner.x1 && outer.y1 >= inner.y1;
  const unique = (what: string, ids: string[]): void => {
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) add('duplicate-id', `${what} id "${id}" is used twice`);
      seen.add(id);
    }
  };

  if (!validRect(room.bounds)) add('bad-bounds', 'the room bounds are not a valid rectangle');
  if (room.entries.length === 0) add('no-entry', 'the room has no entrance');
  unique('solid', room.solids.map((s) => s.id));
  unique('entry', room.entries.map((e) => e.id));
  unique('spawn', (room.spawns ?? []).map((s) => s.id));
  unique('gate', (room.gates ?? []).map((g) => g.id));
  unique('exit', (room.exits ?? []).map((e) => e.id));
  unique('interactable', (room.interactables ?? []).map((i) => i.id));
  unique('hazard', (room.hazards ?? []).map((h) => h.id));
  unique('seal', (room.seals ?? []).map((sl) => sl.id));
  unique('boss', (room.bosses ?? []).map((b) => b.id));
  for (const s of room.solids) if (!validRect(s.rect)) add('bad-solid', `solid "${s.id}" is not a valid rectangle`);

  const solids = room.solids.filter((s) => (s.kind ?? 'solid') === 'solid');
  /** Does a body of this size, feet-centred at (x, y), overlap a solid? */
  const buried = (x: number, y: number, halfWidth: number, height: number): boolean => {
    const body: Rect = { x0: x - halfWidth + 1e-6, x1: x + halfWidth - 1e-6, y0: y + 1e-6, y1: y + height - 1e-6 };
    return solids.some((s) => overlaps(body, s.rect));
  };
  /** Is there floor (a solid or a one-way top) right under the feet? */
  const supported = (x: number, y: number, halfWidth: number): boolean =>
    room.solids.some((s) => s.rect.x0 < x + halfWidth - 0.01 && s.rect.x1 > x - halfWidth + 0.01 && Math.abs(s.rect.y1 - y) <= SUPPORT_TOLERANCE);
  /** Is there a solid just over this point (the head of something that hangs)? */
  const roofAbove = (x: number, headY: number, halfWidth: number): boolean =>
    solids.some((sd) => sd.rect.x0 < x + halfWidth && sd.rect.x1 > x - halfWidth && sd.rect.y0 >= headY - SUPPORT_TOLERANCE && sd.rect.y0 <= headY + PERCH_REACH);
  /** The player's standing body at (x, y), slightly shrunk so touching an edge is not being inside. */
  const bodyAt = (x: number, y: number): Rect => ({ x0: x - player.halfWidth + 1e-6, x1: x + player.halfWidth - 1e-6, y0: y + 1e-6, y1: y + player.height - 1e-6 });
  const inBounds = (x: number, y: number): boolean => x >= room.bounds.x0 && x <= room.bounds.x1 && y >= room.bounds.y0 && y <= room.bounds.y1;

  for (const e of room.entries) {
    if (!inBounds(e.x, e.y)) add('entry-outside', `entrance "${e.id}" is outside the room bounds`);
    else if (buried(e.x, e.y, player.halfWidth, player.height)) add('entry-buried', `entrance "${e.id}" puts the player inside a wall`);
    else if (!supported(e.x, e.y, player.halfWidth)) add('entry-floating', `entrance "${e.id}" has no floor under the player's feet`);
  }

  const gateFlags = new Set<string>();
  for (const sp of room.spawns ?? []) {
    const def = refs.enemies[sp.enemy];
    if (!def) {
      add('unknown-enemy', `spawn "${sp.id}" places the unknown enemy "${sp.enemy}"`);
      continue;
    }
    if (!inBounds(sp.x, sp.y)) add('spawn-outside', `spawn "${sp.id}" is outside the room bounds`);
    else if (buried(sp.x, sp.y, def.body.halfWidth, def.body.height)) add('spawn-buried', `spawn "${sp.id}" puts "${sp.enemy}" inside a wall`);
    else if (!AIRBORNE.has(def.ai?.archetype ?? '') && !supported(sp.x, sp.y, def.body.halfWidth)) add('spawn-floating', `spawn "${sp.id}" has no floor under "${sp.enemy}"`);
    else if (def.ai?.archetype === 'bat' && !roofAbove(sp.x, sp.y + def.body.height, def.body.halfWidth)) add('spawn-no-roof', `spawn "${sp.id}" hangs "${sp.enemy}" from nothing: no roof within ${PERCH_REACH} m over its head`);
    if (sp.defeatFlag !== undefined) {
      if (sp.defeatFlag === '') add('empty-flag', `spawn "${sp.id}" has an empty defeat flag`);
      gateFlags.add(sp.defeatFlag);
    }
  }

  const solidIds = new Set(room.solids.map((s) => s.id));
  for (const g of room.gates ?? []) {
    if (!solidIds.has(g.solid)) add('gate-solid', `gate "${g.id}" points at the solid "${g.solid}", which does not exist`);
    if (g.openWhen === '') add('empty-flag', `gate "${g.id}" opens with an empty flag`);
    if (g.closeWhen === '') add('empty-flag', `gate "${g.id}" is shut by an empty flag`);
    else if (g.closeWhen !== undefined && !g.closeWhen.startsWith(VOLATILE)) add('gate-close-volatile', `gate "${g.id}" is shut by "${g.closeWhen}": a flag that closes a door for a while must be volatile (start with "${VOLATILE}"), or a saved game would come back to a shut door`);
    if (g.openWhen === undefined && g.closeWhen === undefined) add('gate-no-flag', `gate "${g.id}" has neither a flag that opens it nor one that shuts it: it would never change`);
  }

  unique('piece', (room.pieces ?? []).map((pc) => pc.id));
  for (const pc of room.pieces ?? []) {
    if (![pc.x0, pc.y0, pc.x1, pc.y1].every(Number.isFinite) || pc.x1 <= pc.x0 || pc.y1 <= pc.y0) add('piece-box', `piece "${pc.id}" has no box (${pc.x0}, ${pc.y0} → ${pc.x1}, ${pc.y1})`);
    else if (!inBounds(pc.x0, pc.y0) || !inBounds(pc.x1, pc.y1)) add('piece-outside', `piece "${pc.id}" is outside the room bounds`);
    if (!Number.isInteger(pc.hp) || pc.hp < 1) add('piece-hp', `piece "${pc.id}" has ${pc.hp} hits in it: a whole number of at least one`);
    if (room.solids.some((so) => so.rect.x0 < pc.x1 && so.rect.x1 > pc.x0 && so.rect.y0 < pc.y1 && so.rect.y1 > pc.y0)) add('piece-overlaps', `piece "${pc.id}" is inside a solid of the room`);
  }

  for (const i of room.interactables ?? []) {
    if (!Number.isFinite(i.x) || !Number.isFinite(i.y) || !inBounds(i.x, i.y)) add('interactable-outside', `interactable "${i.id}" is outside the room bounds`);
    else if (!supported(i.x, i.y, 0.2)) add('interactable-floating', `interactable "${i.id}" has no floor under it`);
    if (i.verbKey === '') add('interactable-verb', `interactable "${i.id}" has no verb key`);
    if (i.reach && !(i.reach.x > 0 && i.reach.y > 0 && Number.isFinite(i.reach.x) && Number.isFinite(i.reach.y))) add('interactable-reach', `interactable "${i.id}" has a reach that is not positive`);
    if (i.lock !== undefined && !(Number.isInteger(i.lock) && i.lock >= 0 && i.lock <= MAX_INTERACT_LOCK)) {
      add('interactable-lock', `interactable "${i.id}" holds the control for ${i.lock} ticks (0 … ${MAX_INTERACT_LOCK})`);
    }
    for (const f of [i.whenSet, i.whenClear]) if (f === '') add('empty-flag', `interactable "${i.id}" has an empty flag`);
    if (i.actions.length === 0) add('interactable-actions', `interactable "${i.id}" does nothing`);
    for (const a of i.actions) {
      if (a.type === 'acquireCard' && refs.cards && !refs.cards.has(a.cardId)) add('unknown-card', `interactable "${i.id}" gives the unknown card "${a.cardId}"`);
      else if (a.type === 'addBottleSlot' && refs.bottles && !refs.bottles.has(a.bottleId)) add('unknown-bottle', `interactable "${i.id}" gives the unknown bottle "${a.bottleId}"`);
      else if (a.type === 'unlockAbility' && refs.abilities && !refs.abilities.has(a.abilityId)) add('unknown-ability', `interactable "${i.id}" teaches the unknown ability "${a.abilityId}"`);
      else if (a.type === 'setFlag' || a.type === 'clearFlag') {
        if (a.flag === '') add('empty-flag', `interactable "${i.id}" has an action with an empty flag`);
        else if (a.type === 'setFlag') gateFlags.add(a.flag); // a lever may open a door of the room
      } else if (a.type === 'checkpoint') {
        // a shrine puts the hero back at one of the room's entries: it must exist, and be at the shrine (not across the room)
        const entry = room.entries.find((n) => n.id === a.entry);
        if (!entry) add('checkpoint-entry', `interactable "${i.id}" rests at the entry "${a.entry}", which the room does not have`);
        else if (Math.abs(entry.x - i.x) > MAX_CHECKPOINT_DISTANCE) add('checkpoint-far', `interactable "${i.id}" rests at the entry "${a.entry}", ${Math.abs(entry.x - i.x).toFixed(1)} m away from it (at most ${MAX_CHECKPOINT_DISTANCE})`);
      }
    }
  }

  // seals: wards that stand on the ground, inside the room, that name what breaks them and the flag they set, and that hold something
  for (const sl of room.seals ?? []) {
    if (!Number.isFinite(sl.x) || !Number.isFinite(sl.y) || !inBounds(sl.x, sl.y)) add('seal-outside', `seal "${sl.id}" is outside the room bounds`);
    else if (!supported(sl.x, sl.y, 0.2)) add('seal-floating', `seal "${sl.id}" has no floor under it`);
    if ((sl.halfWidth !== undefined && !(sl.halfWidth > 0)) || (sl.height !== undefined && !(sl.height > 0))) add('bad-seal', `seal "${sl.id}" has a size that is not positive`);
    if (sl.accepts.length === 0 || sl.accepts.some((a) => a === '')) add('seal-accepts', `seal "${sl.id}" names no attack that can break it (or an empty one): nothing could ever open it`);
    if (sl.flag === '') add('empty-flag', `seal "${sl.id}" sets an empty flag`);
    else gateFlags.add(sl.flag);
    if (sl.needs === '') add('empty-flag', `seal "${sl.id}" needs an empty flag`);
    else if (sl.needs !== undefined && !gateFlags.has(sl.needs) && !refs.externalFlags?.has(sl.needs)) add('seal-needs', `seal "${sl.id}" needs "${sl.needs}", which nothing sets: it could never be broken`);
    const holds = (room.gates ?? []).some((g) => g.openWhen === sl.flag) || (room.exits ?? []).some((x) => x.requires === sl.flag);
    if (sl.flag !== '' && !holds) add('seal-orphan', `seal "${sl.id}" holds nothing: no gate of the room opens with "${sl.flag}", no exit asks for it`);
  }

  // bosses: a guardian that exists, standing on the ground inside its arena, with a defeat flag for good and a volatile flag for the fight — and
  // an arena that is never a place the hero is put into, left by, or rested in (a fight that began on arrival, or could be walked out of, is not one)
  for (const b of room.bosses ?? []) {
    const def = refs.bosses?.[b.guardian];
    if (refs.bosses && !def) add('unknown-boss', `boss "${b.id}" places the unknown guardian "${b.guardian}"`);
    const body = def?.body ?? { halfWidth: 0.8, height: 3 };
    if (!Number.isFinite(b.x) || !Number.isFinite(b.y) || !inBounds(b.x, b.y)) add('boss-outside', `boss "${b.id}" is outside the room bounds`);
    else if (buried(b.x, b.y, body.halfWidth, body.height)) add('boss-buried', `boss "${b.id}" puts "${b.guardian}" inside a wall`);
    else if (!supported(b.x, b.y, body.halfWidth)) add('boss-floating', `boss "${b.id}" has no floor under "${b.guardian}"`);
    if (b.defeatFlag === '') add('empty-flag', `boss "${b.id}" sets an empty defeat flag`);
    else gateFlags.add(b.defeatFlag);
    if (!b.fightFlag.startsWith(VOLATILE) || b.fightFlag === VOLATILE) add('boss-fight-flag', `boss "${b.id}" raises "${b.fightFlag}" during the fight: it must be volatile (start with "${VOLATILE}" and name something)`);
    else gateFlags.add(b.fightFlag);
    if (!validRect(b.arena)) {
      add('bad-arena', `boss "${b.id}" has an arena that is not a valid rectangle`);
      continue;
    }
    if (!holds(room.bounds, b.arena)) add('arena-outside', `the arena of boss "${b.id}" goes beyond the room`);
    if (b.x < b.arena.x0 || b.x > b.arena.x1 || b.y < b.arena.y0 || b.y > b.arena.y1) add('boss-outside-arena', `boss "${b.id}" stands outside its own arena`);
    const inArena = (x: number, y: number): boolean => x >= b.arena.x0 && x <= b.arena.x1 && y >= b.arena.y0 && y <= b.arena.y1;
    for (const e of room.entries) if (inArena(e.x, e.y)) add('entry-in-arena', `entrance "${e.id}" is inside the arena of boss "${b.id}": the fight would begin the moment the hero arrives (or comes back from a defeat)`);
    for (const x of room.exits ?? []) if (validRect(x.rect) && overlaps(x.rect, b.arena)) add('exit-in-arena', `exit "${x.id}" is inside the arena of boss "${b.id}": the hero could walk out of the fight`);
    for (const i of room.interactables ?? []) {
      if (i.actions.some((a) => a.type === 'checkpoint') && inArena(i.x, i.y)) add('checkpoint-in-arena', `the shrine "${i.id}" is inside the arena of boss "${b.id}": the hero could rest in the middle of the fight`);
    }
  }

  // a door may open with a flag that something in the room sets: a guardian's defeat, a lever
  for (const g of room.gates ?? []) {
    if (g.openWhen !== undefined && g.openWhen !== '' && !gateFlags.has(g.openWhen) && !refs.externalFlags?.has(g.openWhen)) {
      add('gate-flag', `gate "${g.id}" opens with "${g.openWhen}", which nothing sets (no spawn of the room defeats into it, no lever sets it)`);
    }
    if (g.closeWhen !== undefined && g.closeWhen !== '' && !gateFlags.has(g.closeWhen) && !refs.externalFlags?.has(g.closeWhen)) {
      add('gate-close-flag', `gate "${g.id}" is shut by "${g.closeWhen}", which nothing sets (no boss of the room raises it): it would never close`);
    }
  }

  for (const x of room.exits ?? []) {
    if (!validRect(x.rect)) add('bad-exit', `exit "${x.id}" is not a valid rectangle`);
    else if (!overlaps(x.rect, room.bounds)) add('exit-outside', `exit "${x.id}" is outside the room bounds`);
  }

  // hazards: a zone that exists, inside the room, that takes at least a point of life, and where nothing the hero relies on is put
  const hazards = room.hazards ?? [];
  for (const h of hazards) {
    if (!validRect(h.rect)) add('bad-hazard', `hazard "${h.id}" is not a valid rectangle`);
    else if (!overlaps(h.rect, room.bounds)) add('hazard-outside', `hazard "${h.id}" is outside the room bounds`);
    if (h.damage !== undefined && !(Number.isInteger(h.damage) && h.damage >= 1)) add('hazard-damage', `hazard "${h.id}" takes ${h.damage} points of life (a whole number, at least 1)`);
    if (!validRect(h.rect)) continue;
    for (const e of room.entries) {
      if (overlaps(bodyAt(e.x, e.y), h.rect)) add('entry-in-hazard', `entrance "${e.id}" puts the player inside the hazard "${h.id}" (a hero who arrives, or comes back from a defeat, must not start by being hurt)`);
    }
    for (const x of room.exits ?? []) {
      if (validRect(x.rect) && overlaps(x.rect, h.rect)) add('hazard-in-exit', `hazard "${h.id}" overlaps the exit "${x.id}"`);
    }
    for (const i of room.interactables ?? []) {
      if (Number.isFinite(i.x) && Number.isFinite(i.y) && overlaps({ x0: i.x - 0.2, x1: i.x + 0.2, y0: i.y, y1: i.y + 1 }, h.rect)) add('interactable-in-hazard', `interactable "${i.id}" is inside the hazard "${h.id}"`);
    }
  }

  // the camera: limits that exist, are inside the room and hold everything the hero can be at; zones that hold the hero in view
  const limits = room.camera?.bounds;
  if (limits) {
    if (!validRect(limits)) add('bad-camera', 'the camera limits are not a valid rectangle');
    else {
      if (!holds(room.bounds, limits)) add('camera-outside', 'the camera limits go beyond the room: they can only be as wide as the room or tighter');
      for (const e of room.entries) if (!holds(limits, { x0: e.x, x1: e.x, y0: e.y, y1: e.y + player.height })) add('camera-entry', `the camera limits do not hold the entrance "${e.id}": the hero would arrive out of view`);
      for (const x of room.exits ?? []) if (validRect(x.rect) && !holds(limits, x.rect)) add('camera-exit', `the camera limits do not hold the exit "${x.id}"`);
    }
  }
  const zones = room.camera?.zones ?? [];
  unique('camera zone', zones.map((z) => z.id));
  for (const z of zones) {
    if (!validRect(z.rect) || !validRect(z.bounds)) {
      add('bad-camera-zone', `camera zone "${z.id}" has a rectangle that is not valid`);
      continue;
    }
    if (z.bounds.x0 > z.rect.x0 || z.bounds.x1 < z.rect.x1 || z.bounds.y0 > z.rect.y0) add('camera-zone-bounds', `camera zone "${z.id}" holds the view to limits that do not contain the zone itself: the hero would leave the picture`);
    if (z.viewHeight !== undefined && !(Number.isFinite(z.viewHeight) && z.viewHeight >= 4 && z.viewHeight <= 30)) add('camera-zone-zoom', `camera zone "${z.id}" asks for a visible height of ${z.viewHeight} m (4 … 30)`);
    if (z.smoothTime !== undefined && !(Number.isFinite(z.smoothTime) && z.smoothTime >= 0)) add('camera-zone-smooth', `camera zone "${z.id}" eases over ${z.smoothTime} s (0 or more)`);
    for (const f of [z.whenSet, z.whenClear]) {
      if (f === '') add('empty-flag', `camera zone "${z.id}" has an empty flag`);
      else if (f !== undefined && !gateFlags.has(f) && !refs.externalFlags?.has(f)) add('camera-zone-flag', `camera zone "${z.id}" reads "${f}", which nothing sets`);
    }
  }

  // what parts of the room ask of the hero: a part that exists, abilities that exist, and no part named twice
  const needTargets = new Set<string>();
  for (const n of room.needs ?? []) {
    const [kind, id] = n.target.split(':');
    const exists = kind === 'exit' ? (room.exits ?? []).some((x) => x.id === id) : kind === 'item' ? (room.interactables ?? []).some((i) => i.id === id) : false;
    if (!exists) add('need-target', `a need names "${n.target}", which the room does not have (exit:<id> or item:<id>)`);
    if (needTargets.has(n.target)) add('need-duplicate', `"${n.target}" is named by two needs`);
    needTargets.add(n.target);
    if (n.abilities.length === 0) add('need-empty', `the need of "${n.target}" asks for no ability: it is not a need`);
    for (const a of n.abilities) if (refs.abilities && !refs.abilities.has(a)) add('need-ability', `"${n.target}" needs the unknown ability "${a}"`);
  }

  if (room.killY !== undefined && room.killY >= room.bounds.y1) add('bad-killy', 'killY is above the top of the room');
  return issues;
}
