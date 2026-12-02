/**
 * THE PORTS OF THE PLATFORM (docs/PROMPT26-LOG.md F5, docs/MOBILE-READINESS.md): what the game will ask of a store, an ad network, a consent form, a cloud and the hand of the player — as small interfaces, and nothing else. There is NO integration behind any of them
 * (no store, no ad, no account, no cloud exists in this repository, by decision: docs/PUBLISHING.md §3) and nothing here sells, shows or sends anything: the web page binds the `unavailable` adapters (`./unavailable`), which say, truthfully, that there is nothing to
 * buy, show, ask or sync; a native shell, one day, binds real ones from a chunk of its own, the way `app/nativeStorage` and `app/nativeApp` are bound when `window.Capacitor` is there.
 *
 * The rules every adapter answers to (the pure parts of them are in `./entitlements` and `./syncVerdict`, and `tests/helpers/portContracts.ts` checks the rest of any adapter that claims to be one):
 *  1. **Nothing is needed to play.** Every port has a defined "unavailable" answer; the game never waits on one and never fails for one. Offline, signed out, a declined consent, a store that does not answer: the game goes on.
 *  2. **A promise that rejects is a failure of the platform, never of the game:** callers catch it, report it once and carry on with what they had.
 *  3. **The store is the truth about purchases; the game keeps a cache.** What the game remembers can be wrong (a refund, another device); what the store says, when it answers completely, replaces it.
 *  4. **Nothing is granted on a hope:** a purchase that is pending, cancelled or failed grants nothing; only a `purchased` outcome or a complete `owned()` that names it does.
 *  5. **Nothing that sends data is added without a visible decision:** an adapter that makes a request changes what `privacy` (E2E) forbids, on purpose, in the commit that adds it.
 */

/** Where the page is running (what a native shell tells it; `web` is anything else). */
export type PlatformName = 'web' | 'ios' | 'android';

export interface PlatformInfo {
  readonly name: PlatformName;
  /** Inside a native shell (Capacitor), as `Capacitor.isNativePlatform()` says. */
  readonly native: boolean;
}

// ------------------------------------------------------------------------------------------------ purchases

/** What the store can sell. One today — the design names no other (docs/MOBILE-READINESS.md §3.1) — and a new product is a new id here, a new entry in the stores and nothing else. */
export type EntitlementId = 'remove_ads';
export const ENTITLEMENT_IDS: readonly EntitlementId[] = ['remove_ads'];

export interface StoreProduct {
  readonly id: EntitlementId;
  /** The price as the store prints it, in the currency of the player's account. The game never computes, converts or rounds one. */
  readonly price: string;
}

/** How a purchase ended. Only `purchased` grants anything. */
export type PurchaseOutcome =
  | { readonly status: 'purchased'; readonly id: EntitlementId }
  /** The player closed the sheet of the store. */
  | { readonly status: 'cancelled' }
  /** A payment that is not settled (ask-to-buy, a slow method): nothing is granted yet, and `onChange` is called when the store decides. */
  | { readonly status: 'pending' }
  /** The store or the network failed: nothing was charged that the store does not say it charged, nothing is granted. */
  | { readonly status: 'failed'; readonly reason: string };

export interface PurchasePort {
  /** Whether this page can sell anything at all: a native shell with the store's plugin, on an account that may buy. */
  available(): boolean;
  /** What is for sale and at what price, as the store says it. Rejects when the store cannot be reached. */
  products(): Promise<readonly StoreProduct[]>;
  /** Starts the purchase of a product (the store shows its own sheet). */
  purchase(id: EntitlementId): Promise<PurchaseOutcome>;
  /** Everything the account owns of what this game sells. A COMPLETE answer — what it does not name has been refunded or revoked — or a rejection. */
  owned(): Promise<readonly EntitlementId[]>;
  /** Asks the store to restore the account's earlier purchases (iOS requires a visible control for it) and answers what is owned afterwards, as `owned()` does. */
  restore(): Promise<readonly EntitlementId[]>;
  /** Called when the store grants or revokes something outside a purchase the game started (a pending payment settled, a refund, a family member's purchase). Answers what stops listening. */
  onChange(listener: () => void): () => void;
}

// ------------------------------------------------------------------------------------------------ ads

/** The moments of the game at which a rewarded ad may be OFFERED — a choice the player makes, never a thing that interrupts: the pause of a defeat, a rest at a shrine. Never in a fight. */
export type AdPlacement = 'defeat' | 'shrine';

export type AdOutcome =
  /** The player watched it to the end: the reward is theirs. */
  | { readonly status: 'rewarded'; readonly placement: AdPlacement }
  /** The player closed it early: no reward. */
  | { readonly status: 'dismissed' }
  /** There was nothing to show (no fill, no connection, no consent, an ad-free account). */
  | { readonly status: 'unavailable' }
  | { readonly status: 'failed'; readonly reason: string };

export interface RewardedAdPort {
  /** Whether an ad could be shown right now: the network has one ready, the account has not removed ads' offers, consent allows. The game offers nothing when this is false. */
  ready(placement: AdPlacement): boolean;
  /** Shows it, with the game paused and silent for as long as it lasts (the adapter asks the game to pause: `app/` owns that), and says how it ended. */
  show(placement: AdPlacement): Promise<AdOutcome>;
}

// ------------------------------------------------------------------------------------------------ consent and privacy

/** What the player has said about a use of their data. `unknown` has not been asked; `not-required` is a region and a use for which the law asks nothing; `required` is asked and not answered yet. */
export type ConsentStatus = 'unknown' | 'required' | 'granted' | 'denied' | 'not-required';
export type ConsentPurpose = 'ads-personalization' | 'analytics';

export interface ConsentPort {
  /** Whether there is a form to show at all (a native shell with a consent plugin). */
  available(): boolean;
  status(purpose: ConsentPurpose): ConsentStatus;
  /** Shows the platform's own form where the law or the store asks for one (the EU's, the App Store's tracking prompt) and answers the status afterwards. */
  request(purpose: ConsentPurpose): Promise<ConsentStatus>;
  /** The player changed their mind from the settings: the form again, or the platform's own switch. */
  revoke(purpose: ConsentPurpose): Promise<ConsentStatus>;
}

// ------------------------------------------------------------------------------------------------ cloud saves

/** A saved game as the cloud holds it: the text of the save (the game's own versioned format, which `parseProgress` reads and repairs) and what is needed to tell versions apart. */
export interface RemoteSave {
  readonly slot: number;
  readonly text: string;
  /** When it was last written (ms, the `savedAt` of the progress it holds). */
  readonly savedAt: number;
  /** A counter of the writes it has had, kept by the cloud adapter: tells two saves with the same time apart. */
  readonly revision: number;
}

export interface CloudSavePort {
  /** Whether there is an account and a cloud to talk to: signed in, the platform's service reachable. */
  available(): boolean;
  /** The save the cloud holds for a slot, or `null` when it holds none. Rejects when the cloud cannot be reached. */
  pull(slot: number): Promise<RemoteSave | null>;
  /** Writes a save. Resolves to the revision it now has; rejects when the cloud refuses or cannot be reached — the local save is untouched either way. */
  push(slot: number, text: string, savedAt: number): Promise<number>;
}

/** What two saves of the same slot say about each other (`./syncVerdict`). */
export type SyncVerdict = 'same' | 'local-newer' | 'remote-newer' | 'diverged';

// ------------------------------------------------------------------------------------------------ the hand

export type HapticKind = 'light' | 'medium' | 'heavy' | 'warning';

export interface HapticsPort {
  /** Whether this device can make the player feel something (a native plugin; Safari on iPhone has no `vibrate`). */
  available(): boolean;
  impact(kind: HapticKind): void;
}
