import { BottleSet, type BottleDefinition, type BottleRules } from '@/abilities/BottleSet';
import { CardLoadout, type CardDefinition } from '@/abilities/CardLoadout';
import { Magic, type MagicDefinition } from '@/abilities/Magic';
import type { SkillDefinition } from '@/abilities/SkillDefinition';
import { SkillRuntime } from '@/abilities/SkillRuntime';
import { CombatSystem } from '@/combat/CombatSystem';
import { EventBus } from '@/core/events';
import { IdGenerator } from '@/core/ids';
import { log } from '@/core/log';
import { overlaps, type Rect } from '@/core/math';
import { Rng } from '@/core/rng';
import { Scheduler } from '@/core/scheduler';
import { Enemy } from '@/enemies/Enemy';
import type { EnemyDefinition } from '@/enemies/EnemyDefinition';
import type { BossDefinition } from '@/enemies/boss/BossDefinition';
import { createEngineBoss } from '@/enemies/boss/registry';
import { Guardian } from '@/enemies/Guardian';
import type { GuardianDefinition } from '@/enemies/GuardianDefinition';
import { InteractionSystem } from '@/interaction/InteractionSystem';
import { createInputFrame, NEUTRAL_INPUT, type InputFrame } from '@/input/InputFrame';
import { Player } from '@/player/Player';
import type { PlayerDefinition } from '@/player/PlayerDefinition';
import { AbilitySystem, type AbilityDefinition } from '@/progression/AbilitySystem';
import { COMPLETED_FLAG } from '@/progression/adventure';
import { upgradeTotals, type UpgradeDef } from '@/progression/upgrades';
import { WorldFlags } from '@/progression/WorldFlags';
import { bodyRect, CollisionWorld } from '@/world/collision';
import type { Destination, RoomDefinition } from '@/world/RoomDefinition';
import { Actor } from './Actor';
import { DeathFlow, DEFAULT_DEATH_FLOW, type DeathFlowDefinition, type DeathSnapshot } from './DeathFlow';
import type { GameEvents } from './events';
import { HazardSystem, LAVA_LET_GO, type HazardHost } from './HazardSystem';
import { createPlayerStatus, type PlayerStatus } from './PlayerStatus';
import { VOLATILE_FLAG_PREFIX } from './progress';
import { DEFAULT_TRANSITION, RoomTransition, type TransitionDefinition, type TransitionSnapshot } from './RoomTransition';
import { Seal } from './Seal';
import type { SimEntity } from './SimEntity';
import type { SimServices } from './SimServices';
import { ArenaPieces } from './ArenaPieces';

/** Who fights in a room and may hold something shut: an enemy, the Ink Warden, a data-driven guardian — told apart by `kind`, not by class, so the session needs no code of the guardians that come after the Warden to know them. */
type Fighter = Actor & SimEntity & { readonly health: { readonly dead: boolean }; readonly home: Readonly<{ x: number; y: number }> };
/** A creature that fell out of the world within this many ticks of a blow that landed on it was thrown (three seconds: the flight of the hardest knockback and the fall). */
const THROWN_WINDOW_TICKS = 180;
const isGuardian = (e: SimEntity): e is Fighter => (e.kind === 'enemy' || e.kind === 'guardian') && e instanceof Actor;

/** The player's resources, as data (docs/GAME-SPEC-2D.md §10–§11): the magic bar, the bottles and the cards that exist. */
export interface PlayerResources {
  magic: MagicDefinition;
  bottles: { definitions: Readonly<Record<string, BottleDefinition>>; initial: readonly string[]; rules: BottleRules };
  cards: Readonly<Record<string, CardDefinition>>;
  /** The active skills the cards can equip. */
  skills: Readonly<Record<string, SkillDefinition>>;
}

export interface SessionOptions {
  rooms: Readonly<Record<string, RoomDefinition>>;
  player: PlayerDefinition;
  abilities: readonly AbilityDefinition[];
  resources: PlayerResources;
  startRoom: string;
  startEntry?: string;
  seed?: number;
  /** Abilities owned from the start (tests, debug, loading a save). */
  unlocked?: readonly string[];
  /** Durations of the defeat flow (docs/GAME-SPEC-2D.md §9.2). */
  death?: DeathFlowDefinition;
  /** Durations of the room transition (docs/PROMPT6-LOG.md S23). */
  transition?: TransitionDefinition;
  /** The enemy definitions that `RoomDefinition.spawns` refer to, by id. */
  enemies?: Readonly<Record<string, EnemyDefinition>>;
  /** The guardians that `RoomDefinition.bosses` refer to, by id (docs/PROMPT6-LOG.md S29). */
  bosses?: Readonly<Record<string, GuardianDefinition | BossDefinition>>;
  /** World flags set from the start (tests, loading a save). */
  flags?: readonly string[];
  /** The flags that make the hero's life and magic bars bigger (docs/PROMPT21-LOG.md): derived from the flags whenever they change, never saved on their own. */
  upgrades?: readonly UpgradeDef[];
  /** Where the hero comes back after a defeat (a loaded game's last checkpoint). Without it: the entry the session starts at. A place the session does not have is ignored. */
  checkpoint?: Place;
  /** What a loaded game gives back besides the flags and the abilities (`gameplay/progress.ts` builds it from the saved progress). */
  restore?: { cards?: { owned: readonly string[]; equipped: string | null }; bottleSlots?: number };
}

/** A room and one of its entries: where the hero comes back after a defeat (the last checkpoint), and where they last came into a room. */
export type Place = Destination;

/**
 * Root of the simulation. Deterministic: the same options + the same sequence of `InputFrame`s always produce
 * the same state, which is what makes the movement / combat / boss tests possible.
 *
 * It contains no rendering and no DOM. Views subscribe to `bus` and read entity `view` states.
 *
 * Tick order (docs/ARCHITECTURE-2D.md §5.1): hit-stop gate → player → entities → combat → flows → entity flush →
 * scheduler. Later systems (interaction, triggers, resources) slot in at their documented position.
 */
export class GameSession implements SimServices {
  readonly bus = new EventBus<GameEvents>();
  readonly scheduler = new Scheduler();
  readonly rng: Rng;
  readonly ids = new IdGenerator();
  readonly abilities: AbilitySystem;
  readonly player: Player;
  readonly collision = new CollisionWorld();
  readonly combat: CombatSystem;
  /** The magic bar, the bottles and the card equipped: independent resources of the player (docs/GAME-SPEC-2D.md §10–§11). */
  readonly magic: Magic;
  readonly bottles: BottleSet;
  readonly loadout: CardLoadout;
  readonly skills: SkillRuntime;
  /** What the player can interact with: the object in reach has the icon, Interact performs it (docs/GAME-SPEC-2D.md §12). */
  readonly interaction: InteractionSystem;
  /** The defeat flow: dying → fade out → title → respawn → fade in (docs/GAME-SPEC-2D.md §9.2). */
  readonly death: DeathFlow;
  /** The zones of the current room that hurt the hero (spikes): they submit their hitboxes to combat every tick the hero stands in one. */
  readonly hazards = new HazardSystem();
  /** The pieces of this room that the guardian wears down (F3.7); empty in a room that has none. Made again, whole, every time the room is built. */
  pieces: ArenaPieces = new ArenaPieces([], this.collision, { hit: () => undefined });
  /** Walking out of a room into the next: fade out → swap → fade in, one at a time and with the player's control held (docs/PROMPT6-LOG.md S23). */
  readonly transition: RoomTransition;
  /** World memory that outlives room visits and deaths: defeated guardians, opened doors (docs/GAME-SPEC-2D.md §14.3). */
  readonly flags: WorldFlags;

  /** Debug switch: while true the player cannot take damage or die (set by the debug panel). */
  godMode = false;

  private ticks = 0;
  private current: RoomDefinition;
  /** Owner token for everything scheduled on behalf of the current room (cancelled when it unloads). */
  private roomOwner: object = {};
  private lastSafe = { x: 0, y: 0 };
  /** Where the hero comes back after a defeat: the last place they rested at (the start of the session until then). */
  private _checkpoint: Place = { room: '', entry: '' };
  /** The entry the current room was last built at (a connection, a respawn, a rest): where a loaded game puts the hero. */
  private _arrival: Place = { room: '', entry: '' };
  /** Where the session began: the last resort when a checkpoint turns out to name a room it does not have. */
  private readonly origin: Place;
  private disposed = false;

  // ---- what the current room asked for: enemies that leave a flag when they fall, doors, ways out ----
  private readonly defeatFlags = new Map<string, string>();
  /** The volatile flag each boss of the room raises while it fights (S29): raised when it wakes, dropped when it falls. */
  private readonly fightFlags = new Map<string, string>();
  private readonly gateStates = new Map<string, boolean>();
  private readonly exitsTouched = new Set<string>();
  private readonly scratch: Rect = { x0: 0, y0: 0, x1: 0, y1: 0 };
  private readonly transitionScratch: TransitionSnapshot = { phase: 'none', ticks: 0, length: 0 };
  private readonly hazardHost: HazardHost;

  // ---- hit-stop: the world holds still; the player's presses are kept for the first tick after it ----
  private hitStopTicks = 0;
  private readonly latch = createInputFrame();
  private readonly merged = createInputFrame();
  private latched = false;

  // ---- entities: added / removed only at the end of a tick, so nothing changes while another entity iterates ----
  private readonly live: SimEntity[] = [];
  private readonly pendingSpawn: SimEntity[] = [];
  private readonly pendingDespawn = new Set<SimEntity>();

  constructor(private readonly opts: SessionOptions) {
    this.rng = new Rng(opts.seed ?? 1);
    this.abilities = new AbilitySystem(opts.abilities, this.bus, opts.unlocked);
    this.flags = new WorldFlags(this.bus);
    if (opts.flags) this.flags.restore(opts.flags);
    this.combat = new CombatSystem({
      // `GameEvents` extends `CombatEvents`; TypeScript cannot unify the bus' conditional rest parameters across the two
      // catalogues, so the combat events go through this one adapter.
      bus: { emit: (type, payload) => (this.bus.emit as (t: keyof GameEvents, p: unknown) => void)(type, payload) },
      requestHitStop: (n) => this.requestHitStop(n),
    });
    this.player = new Player(opts.player, this.ids.next('player'));
    this.hazardHost = {
      combat: this.combat,
      player: this.player,
      hit: (e) => {
        this.bus.emit('hazard:hit', { roomId: this.current.id, ...e });
        // lava burns once and lets go: the hurt plays out, and the hero is back on the last ground that was safe (a hero who died is the defeat flow's)
        if (e.kind === 'lava') this.scheduler.after(LAVA_LET_GO, () => this.player.health.dead || this.rescuePlayer(), this.roomOwner);
      },
    };
    this.magic = new Magic(opts.resources.magic, (change) => this.bus.emit('magic:changed', change));
    this.bottles = new BottleSet(opts.resources.bottles.definitions, opts.resources.bottles.initial, opts.resources.bottles.rules, (change) =>
      this.bus.emit('bottle:changed', { ...change, states: this.bottles.slots.map((slot) => slot.state) }),
    );
    this.skills = new SkillRuntime(opts.resources.skills);
    this.loadout = new CardLoadout(opts.resources.cards, (change) => {
      this.bus.emit('card:changed', change);
      // a card that teaches an ability gives it to the player the moment it is acquired (progression: `AbilitySystem` owns it)
      const grants = change.type === 'acquired' && change.cardId ? opts.resources.cards[change.cardId]?.grantsAbility : undefined;
      if (grants) this.abilities.unlock(grants);
    });
    this.interaction = new InteractionSystem(
      {
        hasFlag: (flag) => this.flags.has(flag),
        setFlag: (flag) => void this.flags.set(flag),
        clearFlag: (flag) => void this.flags.clear(flag),
        acquireCard: (cardId) => this.loadout.acquire(cardId),
        addBottleSlot: (bottleId) => this.bottles.addSlot(bottleId),
        unlockAbility: (abilityId) => this.abilities.unlock(abilityId),
        checkpoint: (entry) => this.rest(entry),
      },
      {
        available: (e) => this.bus.emit('interaction:available', e),
        lost: (e) => this.bus.emit('interaction:lost', e),
        performed: (e) => this.bus.emit('interaction:performed', e),
      },
    );
    this.death = new DeathFlow(
      {
        scheduler: this.scheduler,
        respawn: () => this.respawnAfterDeath(),
        emitStarted: () => this.bus.emit('death:started', { x: this.player.x, y: this.player.y }),
        emitFadeOut: (ticks) => this.bus.emit('death:fadeOut', { ticks }),
        emitRespawned: () => this.bus.emit('death:respawned', { roomId: this._arrival.room, entryId: this._arrival.entry }),
        emitFadeIn: (ticks) => this.bus.emit('death:fadeIn', { ticks }),
      },
      opts.death ?? DEFAULT_DEATH_FLOW,
    );
    this.transition = new RoomTransition(
      {
        scheduler: this.scheduler,
        swap: (to, exitId) => this.enterRoom(to, exitId),
        emitStarted: (from, exitId, to, ticks) => this.bus.emit('transition:started', { from, exitId, to: { ...to }, ticks }),
        emitFadeOut: (ticks) => this.bus.emit('transition:fadeOut', { ticks }),
        emitFadeIn: (ticks) => this.bus.emit('transition:fadeIn', { ticks }),
        emitFinished: (to) => this.bus.emit('transition:finished', { room: to.room, entry: to.entry }),
        emitCancelled: (reason) => this.bus.emit('transition:cancelled', { reason }),
      },
      opts.transition ?? DEFAULT_TRANSITION,
    );
    // dying costs nothing but a short walk back: the flow starts the moment the player's health reaches 0. A transition that was
    // under way is called off: the defeat flow brings the player back, and no room may be swapped under a hero who is down.
    this.bus.on('player:died', () => {
      this.transition.cancel('death');
      this.death.start();
    });
    // an enemy that guards something leaves its flag behind when it falls; doors follow the flags
    this.bus.on('actor:died', ({ id }) => {
      const flag = this.defeatFlags.get(id);
      if (flag !== undefined) this.flags.set(flag);
      // a boss that falls ends its fight: what it shut (the arena's doors) opens
      const fight = this.fightFlags.get(id);
      if (fight !== undefined) this.flags.clear(fight);
    });
    // a boss that wakes begins its fight: the doors of the arena close behind the hero
    this.bus.on('boss:started', ({ id }) => {
      const fight = this.fightFlags.get(id);
      if (fight !== undefined) this.flags.set(fight);
    });
    this.bus.on('flag:set', () => {
      this.applyGates(true);
      this.applyUpgrades(true);
    });
    this.bus.on('flag:cleared', () => this.applyGates(true));
    // a loaded game: the cards and the bottle slots the hero had (the flags and the abilities come through their own options)
    if (opts.restore?.cards) this.loadout.restore(opts.restore.cards);
    const wanted = opts.restore?.bottleSlots ?? 0;
    for (let i = this.bottles.slots.length; i < wanted; i++) if (!this.bottles.addSlot(opts.resources.bottles.initial[0] ?? '')) break;
    this.applyUpgrades(false);
    this.current = this.requireRoom(opts.startRoom);
    this.buildRoom(this.current, opts.startEntry);
    this.origin = { ...this._arrival };
    this._checkpoint = opts.checkpoint && this.canEnter(opts.checkpoint) ? { ...opts.checkpoint } : { ...this._arrival };
  }

  /**
   * The bars are the size the flags say (docs/PROMPT21-LOG.md): the life and the magic the hero was made with, plus what every upgrade whose flag is set adds. A game that begins with its flags (a loaded one) has the bars full at
   * their size; a vessel taken in play fills the part it added (`announce`).
   */
  private applyUpgrades(announce: boolean): void {
    const defs = this.opts.upgrades;
    if (!defs || defs.length === 0) return;
    const total = upgradeTotals(defs, (f) => this.flags.has(f));
    const hp = this.opts.player.combat.maxHealth + total.maxHealth;
    const health = this.player.health;
    if (hp !== health.max) {
      const gained = hp - health.max;
      health.setMax(hp, !announce);
      if (announce && gained > 0) health.heal(gained);
    }
    this.magic.setMax(this.opts.resources.magic.max + total.maxMagic, !announce);
  }

  /** Simulation ticks elapsed; frozen while hit-stop holds the world still. */
  get now(): number {
    return this.ticks;
  }
  get room(): RoomDefinition {
    return this.current;
  }
  /** The world is frozen by a hit-stop right now (views freeze sprite animation; camera and VFX keep real time). */
  get frozen(): boolean {
    return this.hitStopTicks > 0;
  }
  get hitStopLeft(): number {
    return this.hitStopTicks;
  }
  /** Where the hero comes back after a defeat: the last place they rested at, and the start of the session until then. */
  get checkpoint(): Readonly<Place> {
    return this._checkpoint;
  }
  /** Same thing, under the name the defeat flow and the tests use. */
  get respawnPoint(): Readonly<Place> {
    return this._checkpoint;
  }
  /** The entry the current room was last built at: where a game saved now puts the hero when it is loaded. */
  get arrival(): Readonly<Place> {
    return this._arrival;
  }
  /** One frame of the defeat flow for the overlay. */
  get deathSnapshot(): DeathSnapshot {
    return this.death.snapshot();
  }
  /** One frame of the room transition for the overlay (one object, rewritten on every call: no allocation per frame). */
  get transitionSnapshot(): TransitionSnapshot {
    return this.transition.snapshot(this.transitionScratch);
  }
  /** Live entities (enemies, projectiles…), in spawn order. The player is not in this list. */
  get entities(): readonly SimEntity[] {
    return this.live;
  }
  /** Is the gate of the current room open? (An unknown gate reads as closed.) */
  gateOpen(gateId: string): boolean {
    return this.gateStates.get(gateId) ?? false;
  }
  /** The exits of the current room the player has touched since it was built. */
  get exitsReached(): ReadonlySet<string> {
    return this.exitsTouched;
  }

  /**
   * What the HUD reads, as plain numbers, written into `out` (reused every frame: no allocation in steady state). The
   * interface never touches the player, the resources or any entity: this is the only door.
   */
  status(out: PlayerStatus = createPlayerStatus()): PlayerStatus {
    const h = this.player.health;
    out.life.current = h.current;
    out.life.max = h.max;
    out.life.guard01 = this.player.controller.hurtGuard01;
    out.magic.current = this.magic.current;
    out.magic.max = this.magic.max;
    out.magic.regenerating = this.magic.regenerating;
    const card = this.loadout.equipped;
    out.card.equipped = card !== null;
    out.card.id = card?.id ?? '';
    out.card.nameKey = card?.nameKey ?? '';
    out.card.iconId = card?.iconId ?? '';
    const skill = card ? this.skills.definition(card.skillId) : undefined;
    out.card.cooldown01 = card ? this.skills.cooldown01(card.skillId) : 0;
    out.card.cost = skill?.cost ?? 0;
    out.card.state = !card || !skill ? 'ready' : out.card.cooldown01 > 0 ? 'cooldown' : this.magic.canSpend(skill.cost) ? 'ready' : 'noMagic';
    out.dash.unlocked = this.abilities.has('dash');
    out.dash.cooldown01 = this.player.controller.dashCooldown01;
    const slots = this.bottles.slots;
    out.bottles.length = slots.length;
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i] as (typeof slots)[number];
      const b = (out.bottles[i] ??= { state: 'ready', fill01: 1, iconId: '', secondsLeft: 0 });
      b.state = slot.state;
      b.fill01 = this.bottles.fill(i);
      b.secondsLeft = this.bottles.secondsLeft(i);
      b.iconId = this.bottles.definition(i)?.iconId ?? '';
    }
    const notice = this.interaction.notice();
    out.interaction.active = notice !== null;
    out.interaction.id = notice?.id ?? '';
    out.interaction.kind = notice?.kind ?? '';
    out.interaction.verbKey = notice?.verbKey ?? '';
    out.interaction.x = notice?.x ?? 0;
    out.interaction.y = notice?.y ?? 0;
    const drink = this.player.controller.drinkProgress();
    out.drink.slot = drink.slot;
    out.drink.progress01 = drink.t;
    out.bottleUseful = !h.dead && h.current < h.max && this.bottles.readyCount > 0;
    return out;
  }

  /** Advances the simulation by exactly one fixed step. */
  tick(input: InputFrame): void {
    if (this.disposed) return;
    // 0 — hit-stop: nothing advances, but a press made during the freeze must not be lost
    if (this.hitStopTicks > 0) {
      this.hitStopTicks--;
      this.latchEdges(input);
      return;
    }
    let frame = this.latched ? this.releaseLatch(input) : input;
    this.ticks++;
    // a press can skip the wait of the defeat screen; that press is spent there (it does not also act in the game)
    if (this.death.update(frame)) frame = NEUTRAL_INPUT;
    // walking out of a room: the hero stands still until the next one is on screen — no attack, no jump, no second exit
    if (this.transition.active) frame = NEUTRAL_INPUT;
    this.player.tick(this, frame); // 1
    for (const e of this.live) e.tick(this); // 2
    this.rescueFallenGuardians(); // 2a — nobody a door waits for is lost below the room
    this.hazards.update(this.hazardHost); // 2b — the zones that hurt submit their hitboxes with everyone else's
    this.combat.resolve(); // 3
    this.interaction.update(this.player.body.x, this.player.body.y, !this.player.health.dead); // 4 — who has the icon
    this.magic.tick(this.player.controller.casting); // 6 — resources: the magic regenerates (not while casting), the bottles recharge one at a time
    this.bottles.tick();
    this.skills.tick();
    this.trackSafeGround(); // 7 (flows)
    this.rescueIfFallen();
    this.checkExits();
    this.flushEntities(); // 8
    this.scheduler.tick(); // 9
  }

  /**
   * Loads a room and puts the player at an entry. A room is ALWAYS entered alive: a defeat flow that was running is
   * cancelled (a reload from somewhere else, e.g. the debug panel, must not leave a player with 0 HP).
   */
  loadRoom(roomId: string, entryId?: string): void {
    this.death.cancel();
    this.transition.cancel('reload');
    this.unloadRoom();
    this.current = this.requireRoom(roomId);
    this.buildRoom(this.current, entryId);
    this._checkpoint = { ...this._arrival }; // a room put in place by hand (a playground, the debug panel) is where a defeat brings the hero back
    if (this.player.health.dead) this.revivePlayer();
    this.bus.emit('room:loaded', { roomId: this.current.id, entryId: this._arrival.entry });
  }

  /**
   * The hero rests at the entry `entryId` of this room (an interactable's `checkpoint` action): it is where they come back after a
   * defeat from now on, and where a game saved now puts them. Life, magic and every bottle are restored — resting is the one
   * place the slow recharge of the bottles is skipped — and the effect plays where they stand. An entry the room does not have does nothing.
   */
  rest(entryId: string): void {
    const entry = this.current.entries.find((e) => e.id === entryId);
    if (!entry) {
      log.scope('world').warn(`room "${this.current.id}" has no entry "${entryId}" to rest at`);
      return;
    }
    this._checkpoint = { room: this.current.id, entry: entry.id };
    this._arrival = { ...this._checkpoint };
    this.player.health.restore();
    this.magic.restore();
    this.skills.reset();
    this.bottles.refillAll();
    this.bus.emit('checkpoint:set', { ...this._checkpoint, x: this.player.body.x, y: this.player.body.y });
  }

  /**
   * Puts the player back on the last solid ground they stood on (falling out of the world, debug). A player who is already down
   * is only moved: `respawn` would reset their controller and hand the control back to a hero with no life.
   */
  rescuePlayer(): void {
    const p = this.player;
    if (p.health.dead) p.teleport(this.lastSafe.x, this.lastSafe.y, p.facing);
    else p.respawn(this.lastSafe.x, this.lastSafe.y, p.facing);
    this.collision.probeGround(p.body);
  }

  // ------------------------------------------------------------------------------------------- SimServices

  newId(prefix: string): string {
    return this.ids.next(prefix);
  }

  spawn<T extends SimEntity>(entity: T): T {
    this.pendingSpawn.push(entity);
    return entity;
  }

  despawn(entity: SimEntity): void {
    this.pendingDespawn.add(entity);
  }

  requestHitStop(ticks: number): void {
    this.hitStopTicks = Math.max(this.hitStopTicks, Math.max(0, Math.floor(ticks)));
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unloadRoom();
    this.bus.clear();
    this.scheduler.clear();
  }

  // ---------------------------------------------------------------------------------------------- internals

  private requireRoom(id: string): RoomDefinition {
    const room = this.opts.rooms[id];
    if (!room) throw new Error(`unknown room "${id}"`);
    return room;
  }

  private unloadRoom(): void {
    this.scheduler.cancelOwner(this.roomOwner);
    this.roomOwner = {};
    // Everything that lived in the room goes with it: no entity, hitbox or combatant survives a reload.
    this.pendingSpawn.length = 0;
    for (const e of this.live.splice(0)) this.release(e);
    this.pendingDespawn.clear();
    this.defeatFlags.clear();
    // a fight does not outlive its room: the volatile flags (the arena's doors shut) are forgotten with it, so the next build finds them open
    this.fightFlags.clear();
    this.flags.dropPrefixed(VOLATILE_FLAG_PREFIX);
    this.hazards.setRoom(undefined);
    this.gateStates.clear();
    this.exitsTouched.clear();
    this.interaction.setRoom([]); // the icon of the old room goes away
    this.combat.clear();
    this.collision.clear();
    this.hitStopTicks = 0;
    this.latched = false;
  }

  private buildRoom(room: RoomDefinition, entryId?: string): void {
    for (const s of room.solids) {
      this.collision.add({ id: s.id, rect: { ...s.rect }, kind: s.kind ?? 'solid', enabled: true, tag: s.tag });
    }
    this.combat.add(this.player);
    const entry = room.entries.find((e) => e.id === entryId) ?? room.entries[0];
    if (!entry) throw new Error(`room "${room.id}" has no entries`);
    this.player.respawn(entry.x, entry.y, entry.facing ?? 1);
    this.collision.probeGround(this.player.body);
    this.lastSafe = { x: entry.x, y: entry.y };
    this._arrival = { room: room.id, entry: entry.id };
    this.placeSpawns(room);
    this.placeBosses(room);
    this.placeSeals(room);
    this.pieces = new ArenaPieces(room.pieces ?? [], this.collision, {
      hit: (p, x, y) => {
        this.bus.emit('piece:hit', { id: p.id, x, y, hp: p.hp, max: p.max });
        // the stone answers the rock: the same sound as a seal turning a blow away, there (the boss's strike has already sounded the fall)
        this.bus.emit('seal:rejected', { id: `piece:${p.id}`, attackId: 'rockfall', x, y, direction: 1, shake: p.hp <= 0 ? 0.6 : 0.3 });
      },
    });
    for (const piece of this.pieces.pieces) this.addEntity(piece);
    this.hazards.setRoom(room.hazards);
    this.applyGates(false);
    this.interaction.setRoom(room.interactables ?? []);
  }

  /**
   * Places the room's enemies. They are in the world the moment the room is built (a room is whole when it is loaded),
   * except those whose defeat flag is already set: what was beaten for good stays beaten.
   */
  private placeSpawns(room: RoomDefinition): void {
    for (const sp of room.spawns ?? []) {
      if (sp.defeatFlag !== undefined && this.flags.has(sp.defeatFlag)) continue;
      const def = this.opts.enemies?.[sp.enemy];
      if (!def) throw new Error(`room "${room.id}": spawn "${sp.id}" places the unknown enemy "${sp.enemy}"`);
      const enemy = new Enemy(this.ids.next(def.id), def, { x: sp.x, y: sp.y, facing: sp.facing });
      if (sp.defeatFlag !== undefined) this.defeatFlags.set(enemy.id, sp.defeatFlag);
      this.addEntity(enemy);
    }
  }

  /**
   * Places the room's bosses (docs/PROMPT6-LOG.md S29), except those already beaten: a boss's defeat flag is the world's memory of it, so a
   * guardian that fell is never built again. A boss that is placed waits dormant in its arena until the hero steps into it.
   */
  private placeBosses(room: RoomDefinition): void {
    for (const b of room.bosses ?? []) {
      if (this.flags.has(b.defeatFlag)) continue;
      const def = this.opts.bosses?.[b.guardian];
      if (!def) throw new Error(`room "${room.id}": boss "${b.id}" places the unknown guardian "${b.guardian}"`);
      // the Warden is the class written for it; the guardians after it are the data-driven engine (`phases` is what tells them apart), which is loaded with them (`enemies/boss/registry.ts`)
      const at = { x: b.x, y: b.y, facing: b.facing };
      const boss = 'phases' in def ? createEngineBoss(this.ids.next(def.id), def, at, b.arena) : new Guardian(this.ids.next(def.id), def, at, b.arena);
      this.defeatFlags.set(boss.id, b.defeatFlag);
      this.fightFlags.set(boss.id, b.fightFlag);
      this.addEntity(boss);
    }
  }

  /**
   * Places the room's seals (docs/PROMPT6-LOG.md S28), except those already broken: a seal's flag is the world's memory of it, so a ward
   * that was broken is never built again and the door it held stays open. Breaking one is announced like the fall of a guardian, which is
   * how its flag gets set.
   */
  private placeSeals(room: RoomDefinition): void {
    for (const sl of room.seals ?? []) {
      if (this.flags.has(sl.flag)) continue;
      const seal = new Seal(this.ids.next('seal'), sl);
      this.defeatFlags.set(seal.id, sl.flag);
      this.addEntity(seal);
    }
  }

  /** Opens or closes every gate of the room to match the flags (a gate is one of the room's solids, switched off while open). */
  private applyGates(announce: boolean): void {
    for (const g of this.current.gates ?? []) {
      // open when its flag says so (or when it has none), unless a fight has shut it
      const open = (g.openWhen === undefined || this.flags.has(g.openWhen)) && !(g.closeWhen !== undefined && this.flags.has(g.closeWhen));
      const collider = this.collision.get(g.solid);
      if (collider) collider.enabled = !open;
      const was = this.gateStates.get(g.id);
      this.gateStates.set(g.id, open);
      if (announce && was !== open) this.bus.emit('gate:changed', { roomId: this.current.id, gateId: g.id, open });
    }
  }

  /**
   * `exit:reached`, once per exit per room build, while the player is alive and touching its zone. An exit that leads somewhere
   * also starts the room transition; one marked `end` (the way out of the world) also completes the adventure (`adventure:ended`). A way that is shut (`requires`) does nothing; and nothing starts while another transition
   * runs or while the defeat flow brings the player back — the zone is not spent then, so a hero still standing in it afterwards
   * goes through.
   */
  private checkExits(): void {
    const exits = this.current.exits;
    if (!exits || exits.length === 0 || this.player.health.dead) return;
    const body = bodyRect(this.player.body, this.scratch);
    for (const x of exits) {
      if (this.exitsTouched.has(x.id) || !overlaps(body, x.rect)) continue;
      if (x.requires !== undefined && !this.flags.has(x.requires)) continue;
      if (x.to && (this.transition.active || this.death.active)) continue;
      this.exitsTouched.add(x.id);
      this.bus.emit('exit:reached', { roomId: this.current.id, exitId: x.id, ...(x.to ? { to: x.to } : {}) });
      if (x.end) {
        // the way out of the world: the game remembers it was taken to its end (saved with the rest of the flags) before anything is told
        this.flags.set(COMPLETED_FLAG);
        this.bus.emit('adventure:ended', { roomId: this.current.id, exitId: x.id });
      }
      if (!x.to) continue;
      if (this.canEnter(x.to)) {
        this.transition.begin(this.current.id, x.id, x.to);
        return;
      }
      // a session that was not given the destination (a test that walks one room): the zone is only an event, as in a room without `to`
      log.scope('world').warn(`exit "${this.current.id}/${x.id}" leads to "${x.to.room}:${x.to.entry}", which this session does not have`);
    }
  }

  /** Is there a room to go to, with that entry? */
  private canEnter(to: Destination): boolean {
    return this.opts.rooms[to.room]?.entries.some((e) => e.id === to.entry) ?? false;
  }

  /**
   * The exit `exitId` may be touched again. The host calls it when the hero touched a way on to a room that the session did not have yet (the rooms of the world after the Sanctum arrive after the first frame, in a chunk of their own):
   * once they are in, the hero who is still standing in the zone takes the transition on the next tick, instead of finding the way shut until the room is reloaded.
   */
  rearmExit(exitId: string): void {
    this.exitsTouched.delete(exitId);
  }

  /**
   * The swap of a room transition, in one step: the old room goes (everything that lived in it with it) and the new one is built with
   * the player at the entry the exit named. The player keeps their health, resources and flags; `buildRoom` makes the entry the
   * respawn point.
   */
  private enterRoom(to: Destination, exitId: string): void {
    const from = this.current.id;
    this.bus.emit('room:exiting', { roomId: from, exitId, to: { ...to } });
    this.unloadRoom();
    this.current = this.requireRoom(to.room);
    this.buildRoom(this.current, to.entry);
    this.bus.emit('room:loaded', { roomId: this.current.id, entryId: to.entry });
    this.bus.emit('room:entered', { roomId: this.current.id, entryId: to.entry, from });
  }

  /**
   * The defeat flow's respawn: load the room of the last checkpoint — which may not be the room the hero fell in — with its enemies
   * and entities back, the collision rebuilt without leaks, and give the player full health. Abilities, items and flags are untouched:
   * dying costs nothing but the way back.
   */
  private respawnAfterDeath(): void {
    // the last checkpoint — and if it names a room or an entry this session does not have (a damaged or outdated save), the place the
    // session began at, so there is ALWAYS somewhere valid to come back to
    let { room, entry } = this._checkpoint;
    if (!this.canEnter(this._checkpoint)) {
      log.scope('world').warn(`the checkpoint "${room}:${entry}" does not exist: back to the start`);
      ({ room, entry } = this.origin);
      this._checkpoint = { ...this.origin };
    }
    this.unloadRoom();
    this.current = this.requireRoom(room);
    this.buildRoom(this.current, entry);
    this.revivePlayer();
    this.bus.emit('room:loaded', { roomId: this.current.id, entryId: this._arrival.entry });
  }

  /** Coming back from a defeat: life AND magic full (GAME-SPEC-2D §9.2). The bottles are NOT refilled: their recharge is slow on purpose. */
  private revivePlayer(): void {
    this.player.revive();
    this.magic.restore();
    this.skills.reset();
  }

  /** End-of-tick entity bookkeeping: despawns first (explicit and `expired`), then spawns. */
  private flushEntities(): void {
    if (this.pendingDespawn.size > 0) {
      for (const e of this.pendingDespawn) {
        const i = this.live.indexOf(e);
        if (i >= 0) {
          this.live.splice(i, 1);
          this.release(e);
        } else {
          const j = this.pendingSpawn.indexOf(e);
          if (j >= 0) this.pendingSpawn.splice(j, 1); // spawned and removed in the same tick: it never existed
        }
      }
      this.pendingDespawn.clear();
    }
    for (let i = this.live.length - 1; i >= 0; i--) {
      const e = this.live[i] as SimEntity;
      if (e.expired) {
        this.live.splice(i, 1);
        this.release(e);
      }
    }
    if (this.pendingSpawn.length > 0) {
      const joining = this.pendingSpawn.splice(0);
      for (const e of joining) this.addEntity(e);
    }
  }

  private addEntity(e: SimEntity): void {
    this.live.push(e);
    e.onSpawn?.(this);
    this.bus.emit('entity:spawned', { entity: e });
  }

  private release(e: SimEntity): void {
    e.dispose?.(this);
    this.bus.emit('entity:despawned', { entity: e });
  }

  private latchEdges(i: InputFrame): void {
    const l = this.latch;
    l.jumpPressed ||= i.jumpPressed;
    l.jumpReleased ||= i.jumpReleased;
    l.attackPressed ||= i.attackPressed;
    l.dashPressed ||= i.dashPressed;
    l.abilityPressed ||= i.abilityPressed;
    if (i.bottlePressed) {
      l.bottlePressed = true;
      l.bottleSlot = i.bottleSlot;
    }
    l.interactPressed ||= i.interactPressed;
    l.dropPressed ||= i.dropPressed;
    l.pausePressed ||= i.pausePressed;
    this.latched = true;
  }

  /** The first tick after a freeze: the CURRENT sticks / held buttons plus every press made while frozen. */
  private releaseLatch(i: InputFrame): InputFrame {
    const l = this.latch;
    const m = this.merged;
    m.move.x = i.move.x;
    m.move.y = i.move.y;
    m.jumpHeld = i.jumpHeld;
    m.attackHeld = i.attackHeld;
    m.dashHeld = i.dashHeld;
    m.abilityHeld = i.abilityHeld;
    m.device = i.device;
    m.jumpPressed = i.jumpPressed || l.jumpPressed;
    m.jumpReleased = i.jumpReleased || l.jumpReleased;
    m.attackPressed = i.attackPressed || l.attackPressed;
    m.dashPressed = i.dashPressed || l.dashPressed;
    m.abilityPressed = i.abilityPressed || l.abilityPressed;
    m.bottlePressed = i.bottlePressed || l.bottlePressed;
    m.bottleSlot = i.bottlePressed ? i.bottleSlot : l.bottlePressed ? l.bottleSlot : -1;
    m.interactPressed = i.interactPressed || l.interactPressed;
    m.dropPressed = i.dropPressed || l.dropPressed;
    m.pausePressed = i.pausePressed || l.pausePressed;
    l.jumpPressed = l.jumpReleased = l.attackPressed = l.dashPressed = l.abilityPressed = l.pausePressed = false;
    l.bottlePressed = l.interactPressed = l.dropPressed = false;
    l.bottleSlot = -1;
    this.latched = false;
    return m;
  }

  private trackSafeGround(): void {
    const b = this.player.body;
    const g = b.ground;
    if (!b.grounded || !g || g.kind !== 'solid') return;
    if (b.x > g.rect.x0 + 0.6 && b.x < g.rect.x1 - 0.6 && !this.hazards.touches(bodyRect(b, this.scratch))) {
      this.lastSafe.x = b.x;
      this.lastSafe.y = b.y;
    }
  }

  /**
   * An enemy or a guardian that fell out of the world — a pit with no floor, a blow that threw it over a ledge — comes back to where it was placed, with the life it had. What it guards (a door that opens
   * with its fall, a way on) must not be lost below the room: the hero would be shut in with nothing left to beat, and only a reload would free them. A body that is already gone is let fall.
   */
  private rescueFallenGuardians(): void {
    const killY = this.current.killY ?? this.current.bounds.y0 - 10;
    for (const e of this.live) {
      if (!isGuardian(e)) continue;
      if (e.body.y >= killY || e.health.dead) continue;
      // told apart for whoever reads the log (docs/PROMPT26-LOG.md F1.1): a body a blow threw over a ledge is the case this net is FOR (it says so quietly); one that got there by itself — a leap that came down in the pit, a roll that
      // went off the end — is a fault of its brain, and it says so, with where it was and how it was moving, because the net hides it from the player
      const thrown = e instanceof Enemy && e.lastHitAt >= 0 && this.now - e.lastHitAt <= THROWN_WINDOW_TICKS;
      const where = `${e instanceof Enemy ? e.state : e.kind} at (${e.body.x.toFixed(1)}, ${e.body.y.toFixed(1)}), moving (${e.body.vx.toFixed(1)}, ${e.body.vy.toFixed(1)})`;
      e.teleport(e.home.x, e.home.y, e.facing);
      this.collision.probeGround(e.body);
      if (thrown) log.scope('world').debug(`"${e.id}" was thrown out of "${this.current.id}" by a blow and was put back where it was placed`);
      else log.scope('world').warn(`"${e.id}" fell out of "${this.current.id}" by itself (${where}) and was put back where it was placed`);
    }
  }

  private rescueIfFallen(): void {
    const killY = this.current.killY ?? this.current.bounds.y0 - 10;
    if (this.player.body.y < killY) this.rescuePlayer();
  }
}
