import { SafeStore } from '@/save/SafeStore';
import type { StorageAdapter } from '@/save/StorageAdapter';
import { ENTITLEMENT_IDS, type EntitlementId, type PurchaseOutcome, type PurchasePort } from './ports';

/**
 * WHAT THE PLAYER OWNS (docs/MOBILE-READINESS.md §3.1): a cache of what the store says, and the rules for keeping it honest. The store is the truth — `owned()` answers completely or rejects — and this remembers the last answer so that the game knows, at
 * once and offline, whether to offer an ad or hide a button. It is not part of the saved game: a save exported, imported, deleted or copied to another phone neither carries a purchase nor loses one, and a restored purchase is the store's doing.
 *
 *  - **Nothing is granted on a hope:** only an outcome `purchased` for the very product asked for, or a complete answer of the store that names it, grants anything. Cancelled, pending and failed grant nothing.
 *  - **A complete answer replaces the cache** — a refund or a revocation takes the entitlement away — **and a failure to answer changes nothing:** a phone with no signal never loses what it owns.
 *  - **It cannot fail the game:** a store that rejects, a cache that cannot be read or written are reported once (`warn`) and the game goes on with what it has in memory.
 *  - **Deleting the player's data** (`forget`) removes the cache and nothing else: the store still knows, and the next `refresh` — or the player's "restore purchases" — brings it back.
 */
export const ENTITLEMENTS_KEY = 'troid.entitlements';

interface Cache {
  version: 1;
  owned: EntitlementId[];
  /** When the store last answered completely (ms). */
  checkedAt: number;
}

const known = (id: unknown): id is EntitlementId => typeof id === 'string' && (ENTITLEMENT_IDS as readonly string[]).includes(id);

/** What a stored text means: a cache of this version, with the ids this build sells and each once; anything else is no cache at all. */
export function parseCache(text: string): Cache | null {
  try {
    const v = JSON.parse(text) as Record<string, unknown> | null;
    if (!v || typeof v !== 'object' || v['version'] !== 1 || !Array.isArray(v['owned'])) return null;
    const checkedAt = typeof v['checkedAt'] === 'number' && Number.isFinite(v['checkedAt']) ? v['checkedAt'] : 0;
    return { version: 1, owned: [...new Set((v['owned'] as unknown[]).filter(known))], checkedAt };
  } catch {
    return null;
  }
}

export interface EntitlementsOptions {
  now?: () => number;
  warn?: (message: string) => void;
}

export class Entitlements {
  private owned = new Set<EntitlementId>();
  private readonly cache: SafeStore<Cache>;
  private readonly listeners = new Set<() => void>();
  private stopListening: (() => void) | null = null;
  private stopped = false;
  private readonly now: () => number;
  private readonly warn: (message: string) => void;
  private warned = false;

  constructor(
    storage: StorageAdapter,
    private readonly purchases: PurchasePort,
    options: EntitlementsOptions = {},
  ) {
    this.now = options.now ?? Date.now;
    this.warn = options.warn ?? (() => undefined);
    this.cache = new SafeStore<Cache>(storage, { key: ENTITLEMENTS_KEY, label: 'purchases', parse: parseCache, warn: (m) => this.report(m) });
  }

  /** Reads what the player had last time (so the game knows at once, offline) and starts listening to the store. It does not wait for the store: `refresh()` does. */
  async start(): Promise<void> {
    const cached = await this.cache.load();
    if (cached) this.owned = new Set(cached.owned);
    this.stopListening = this.purchases.onChange(() => void this.refresh());
  }

  stop(): void {
    this.stopped = true;
    this.stopListening?.();
    this.stopListening = null;
    this.listeners.clear();
  }

  has(id: EntitlementId): boolean {
    return this.owned.has(id);
  }

  /** Called whenever what the player owns changes (a purchase, a restore, a refund seen at a refresh). Answers what stops listening. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** Asks the store what the account owns and keeps what it says. A store that is not there, or does not answer, changes nothing. */
  async refresh(): Promise<void> {
    if (!this.purchases.available()) return;
    let answer: readonly EntitlementId[];
    try {
      answer = await this.purchases.owned();
    } catch (error) {
      this.report(`the store did not say what is owned (${describe(error)}): what was known stays`);
      return;
    }
    await this.replace(answer);
  }

  /** The player asked to buy. Only `purchased`, for the product asked for, grants it. */
  async buy(id: EntitlementId): Promise<PurchaseOutcome> {
    if (!this.purchases.available()) return { status: 'failed', reason: 'there is no store on this platform' };
    let outcome: PurchaseOutcome;
    try {
      outcome = await this.purchases.purchase(id);
    } catch (error) {
      return { status: 'failed', reason: describe(error) };
    }
    if (outcome.status === 'purchased' && outcome.id === id && known(id)) await this.replace([...this.owned, id], false);
    return outcome;
  }

  /** The player asked to restore earlier purchases (the control iOS requires to be visible). Answers what is owned afterwards; a store that fails leaves everything as it was. */
  async restore(): Promise<readonly EntitlementId[]> {
    if (!this.purchases.available()) return [...this.owned];
    try {
      await this.replace(await this.purchases.restore());
    } catch (error) {
      this.report(`the store could not restore the purchases (${describe(error)}): what was known stays`);
    }
    return [...this.owned];
  }

  /** The player deleted their data: the cache goes. (The store still knows what the account owns: a refresh, or "restore purchases", brings it back.) */
  async forget(): Promise<void> {
    this.owned = new Set();
    await this.cache.write(JSON.stringify({ version: 1, owned: [], checkedAt: 0 } satisfies Cache));
    this.notify();
  }

  /** Keeps `ids` (those this build sells) as what is owned. `complete`: the store said it all, so what is not in it is taken away. */
  private async replace(ids: readonly EntitlementId[], complete = true): Promise<void> {
    if (this.stopped) return;
    const next = new Set(ids.filter(known));
    const before = [...this.owned].sort().join();
    this.owned = complete ? next : new Set([...this.owned, ...next]);
    const changed = before !== [...this.owned].sort().join();
    const stored = await this.cache.write(JSON.stringify({ version: 1, owned: [...this.owned].sort(), checkedAt: complete ? this.now() : 0 } satisfies Cache));
    if (!stored) this.report('the purchases could not be written to the storage: they are kept for this session');
    if (changed) this.notify();
  }

  private notify(): void {
    for (const l of [...this.listeners]) {
      try {
        l();
      } catch {
        // a listener that fails is its own problem
      }
    }
  }

  private report(message: string): void {
    if (this.warned) return;
    this.warned = true;
    this.warn(message);
  }
}

const describe = (error: unknown): string => (error instanceof Error ? error.message : String(error));
