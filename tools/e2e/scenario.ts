import type { BrowserContext, Page } from 'playwright-core';
import type { ArrivalState } from '@/app/testHooks';
import type { ArtSnapshot } from '@/assets/artLibrary';

/** What every E2E scenario receives. */
export interface Ctx {
  page: Page;
  /** Fresh load of the game at `?<query>` (hooks on). Resolves when the player model has loaded. */
  open(query?: string, size?: { width: number; height: number; dpr?: number; touch?: boolean; prepare?: (context: BrowserContext) => Promise<void>; waitForCosmetics?: boolean }): Promise<void>;
  shot(name: string): Promise<void>;
  /** Advances the simulation by `n` ticks with the CURRENT keyboard/mouse state. */
  step(n: number): Promise<void>;
  state(): Promise<GameState>;
  /** Places the player (and cuts the camera) at a world position. */
  teleport(x: number, y: number): Promise<void>;
  errors: string[];
  warnings: string[];
}

/** A rectangle in world metres, +y up. */
export interface Box {
  x0: number; y0: number; x1: number; y1: number;
}

export interface GameState {
  x: number; y: number; vx: number; vy: number; grounded: boolean; anim: string; state: string;
  tick: number; fps: number; calls: number; triangles: number;
  /** The body is the crouched size, and its current collision height in metres. */
  crouched?: boolean;
  bodyHeight?: number;
  /** 2D view only: combat. */
  health?: number;
  maxHealth?: number;
  hitStop?: number;
  now?: number;
  /** Camera shake trauma 0..1. */
  trauma?: number;
  /** Impacts that shook the camera, and the strength of the last one. */
  shakes?: { count: number; last: number };
  invulnerable?: boolean;
  blink?: boolean;
  flash?: number;
  combat?: { attack: string | null; phase: string; ticks: number; combo: number };
  dummies?: Array<{ id: string; x: number; y: number; vx: number; hp: number; hits: number }>;
  enemies?: Array<{
    id: string; def: string; state: string; ticks: number; x: number; y: number; vx: number; facing: number;
    hp: number; hits: number; anim: string; phase: string; phaseT: number; opacity: number;
  }>;
  /** 2D view only: the room, the world flags, each gate (open in the simulation, and how drawn: 1 closed → 0 gone) and the exits touched. */
  /** 2D view only: the boss of the room, when one stands (S29). */
  boss?: { id: string; def: string; state: string; ticks: number; x: number; y: number; facing: number; hp: number; maxHp: number; attack: string | null; enraged: boolean; marks: Array<{ x: number; w: number; t01: number }>; opacity: number } | null;
  /** 2D view only: how many objects each scene layer holds (rebuilding a room must not grow any of them). */
  scene?: Record<string, number>;
  room?: string;
  flags?: string[];
  gates?: Record<string, { open: boolean; alpha: number | null }>;
  /** 2D view only (S45): what the art draws of the room — `null` while the blockout draws all of it. */
  roomArt?: { solids: string[]; gates: string[]; exits: string[]; hazards: string[]; interactables: string[]; seals: string[]; guardians: string[]; creatures: string[]; backdrop: string[]; sprites: number; lacking: Record<string, string[]>; notes: string[] } | null;
  /** 2D view only: the pieces of the scenery that follow a flag of the world, and how shown each is (0 … 1). */
  roomArtGates?: Array<{ piece: string; level: number }>;
  exits?: string[];
  views?: number;
  /** 2D view only: the defeat flow, the interface language and the respawn point. */
  death?: { phase: string; ticks: number; length: number; canSkip: boolean };
  /** 2D view only: the room transition (fade out → swap → black → fade in); phase `none` when there is none. */
  transition?: { phase: string; ticks: number; length: number };
  /** 2D view only (docs/PROMPT13-LOG.md): the arrival at a room — whether the world is held at the black of a change of zone, the loading indicator, how the last arrivals went, what is arriving. */
  arrival?: ArrivalState;
  lang?: string;
  /** 2D view only: the device the player used last (keyboard / touch / gamepad). */
  device?: string;
  /** 2D view only: the magic, the equipped card, the state of each bottle and the projectiles in flight. */
  magic?: number;
  card?: string | null;
  bottles?: string[];
  projectiles?: Array<{ id: string; x: number; y: number; facing: number }>;
  respawnPoint?: { room: string; entry: string };
  /** 2D view only (S30): the master volume (level 0–1 and the gain of it), the quality profile in force and what it costs, the main key of each action, whether the menu is open. */
  volume?: { level: number; gain: number; levels: { master: number; music: number; sfx: number; ambience: number }; gains: { master: number; music: number; sfx: number; ambience: number } };
  /** The sound itself (docs/PROMPT18-LOG.md): the engine, the music, the ambience, the conductor, the loader — `null` while its chunk has not arrived or the page makes no sound (`?audio=off`, the default under `?hooks=1`). */
  audio?: {
    engine: { state: string; paused: boolean; voices: number; peakVoices: number; peakSources: number; played: number; stolen: number; dropped: Record<string, number>; active: Record<string, number>; recent: string[] };
    levels: { master: number; music: number; sfx: number; ambience: number };
    music: { current: string | null; leaving: string[]; wanted: string | null; layers: Record<string, number>; sources: number; loading: boolean; loaded: string[] };
    ambience: { current: string | null; leaving: string[]; wanted: string | null; layers: Record<string, number>; sources: number; loading: boolean; loaded: string[] };
    conductor: { room: string; boss: string; threat: number; dead: boolean; paused: boolean; drive: number; life: number };
    loader: { bytes: number; fetched: number; groups: Record<string, { state: string; refs: number; loaded: number; failed: number; bytes: number }>; seams: Record<string, { before: { step: number; jumpDb: number }; after: { step: number; jumpDb: number } }> };
    meter: { rms: number; peak: number } | null;
    formats: string[];
    sounds: number;
    tracks: number;
  } | null;
  quality?: { setting: string; tier: string; renderer: 'webgl' | 'canvas'; resolution: number; particleBudget: number | null; spriteBudget: number | null };
  keys?: Record<string, string>;
  menuOpen?: boolean;
  /** 2D view only (docs/PROMPT14-LOG.md): the saved game being played (`null`: a playground), what the game has counted of it, and what the page is telling the player about it. */
  slot?: number | null;
  stats?: { ticks: number; deaths: number; kills: number; rooms: string[] };
  notice?: { kind: string | null; slot: number; opacity: number; text: string };
  /** 2D view only (S36): which look draws the protagonist — the mode, the look on screen, the id of the art's set (null until it is attached), the clips it provides and the required ones it still lacks. */
  visual?: { mode: string; shows: string; art: string | null; provides: string[]; lacks: string[] };
  /** 2D view only (S40): the four boxes of the hero in world metres — the picture that is SEEN, the body that COLLIDES, the hurtbox that is HURT and the hitbox that HITS (`null` when no blow is out). */
  boxes?: { visual: Box; body: Box; hurtbox: Box; hitbox: Box | null };
  /** 2D view only (S42): where each parallax layer sits (view-space metres) and the pivot of the world they follow — `layer = (1 − factor) × pivot`. */
  parallax?: { pivot: { x: number; y: number }; layers: Record<'backdropFar' | 'backdropMid' | 'backdropNear' | 'foreground', { x: number; y: number }> };
  /** 2D view only (S41): the cues of the sound to come — how many in all, how many of each and the last ones (oldest first). `null` until the effects have arrived. */
  cues?: { total: number; counts: Record<string, number>; recent: Array<{ cue: string; tick: number; x: number | null; y: number | null; intensity: number; variant: string }> } | null;
  /** 2D view only (S35): the art library — what it holds, what it has fetched; `null` for a page with no art (it never loads the library). */
  art?: ArtSnapshot | null;
  /** 2D view only: VFX counters. */
  vfx?: { particles: number; sprites: number; spawned: number; dropped: number; unplayed: number; peakParticles: number; poolCreated: number };
  /** 2D view only (phase H): where the light of the effects comes from — the art's shapes or the game's own, and the sequences the art gave — or `null` before the effects have arrived. */
  vfxLook?: { origin: 'art' | 'procedural'; sequences: string[] } | null;
  /** The light the energy casts on the world (phase I): `null` without it (`?light=off`). */
  lights?: { lit: number; capacity: number; pulses: number; pulseCapacity: number; total: number; lights: Array<{ key: string; kind: string; level: number; x: number; y: number }> } | null;
  /** The atmosphere of the screen (phase I): `null` without it (`?light=off`). */
  screen?: { room: string; fighting: boolean; strength: number; pulses: string[]; calm: boolean } | null;
  /** 2D view only (phase H): what the bolt in flight and the boss's warnings are drawn with (`null`: there is none now). */
  looks?: { bolt: boolean | null; marks: number | null };
  /** 2D view only: median / worst GL draw calls per frame over the last 120 frames. */
  draws?: number;
  drawsMax?: number;
  /** 2D view only: viewport layout and canvas sizes. */
  view?: { contentWidth: number; contentHeight: number; ppm: number; resolution: number; visibleWidth: number; barX: number; barY: number; rotateDevice: boolean };
  canvas?: { cssWidth: number; cssHeight: number; width: number; height: number };
  /** 2D view only: the player's sprite (set, frame on screen, facing, anchors in world metres). */
  sprite?: {
    set: string;
    frame: string | null;
    facing: number;
    visible: boolean;
    hand: { x: number; y: number };
    grip: { x: number; y: number };
    tip: { x: number; y: number };
  };
  /** 2D view only: camera centre (world metres), the visible height, the zone that holds the view (`null`: the room's own limits) and the limits it is held to now. */
  camera?: { x: number; y: number; viewHeight: number; zone: string | null; limits: { x0: number; y0: number; x1: number; y1: number } | null };
}

export interface Scenario {
  name: string;
  run(ctx: Ctx): Promise<void>;
}
