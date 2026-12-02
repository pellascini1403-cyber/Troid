import { describe, expect, it } from 'vitest';
import { Entitlements, ENTITLEMENTS_KEY, parseCache } from '@/platform';
import { MemoryStorage } from '@/save/StorageAdapter';
import { FakeStore } from '../../helpers/fakeStore';

/**
 * WHAT THE PLAYER OWNS (docs/PROMPT26-LOG.md F5, docs/MOBILE-READINESS.md §3.1): the rules the game keeps around a store, proven against a fake one that does what a test says. Nothing here is a store and nothing is bought: what is checked is that a purchase that
 * did not happen grants nothing, that a refund takes something away, that a phone with no signal loses nothing and that a cache that has been tampered with cannot break the game.
 */
async function make(): Promise<{ owned: Entitlements; store: FakeStore; storage: MemoryStorage; warnings: string[]; again: () => Promise<Entitlements> }> {
  const store = new FakeStore();
  const storage = new MemoryStorage();
  const warnings: string[] = [];
  const build = async (): Promise<Entitlements> => {
    const e = new Entitlements(storage, store, { now: () => 1000, warn: (m) => void warnings.push(m) });
    await e.start();
    return e;
  };
  return { owned: await build(), store, storage, warnings, again: build };
}

describe('Entitlements: what is granted', () => {
  it('owns nothing until the store says so', async () => {
    const { owned } = await make();
    expect(owned.has('remove_ads')).toBe(false);
  });

  it('a purchase that went through grants the product, tells whoever listens once, and is still there the next time the game starts', async () => {
    const { owned, again, store } = await make();
    let told = 0;
    owned.onChange(() => void told++);
    expect(await owned.buy('remove_ads')).toEqual({ status: 'purchased', id: 'remove_ads' });
    expect(owned.has('remove_ads')).toBe(true);
    expect(told).toBe(1);
    expect(store.calls).toContain('purchase:remove_ads');
    expect((await again()).has('remove_ads'), 'the cache is there at the next start, before the store has been asked anything').toBe(true);
  });

  it('a purchase that was cancelled, is pending or failed grants nothing and writes nothing', async () => {
    const { owned, store, storage } = await make();
    for (const outcome of [{ status: 'cancelled' }, { status: 'pending' }, { status: 'failed', reason: 'declined' }] as const) {
      store.next = outcome;
      expect((await owned.buy('remove_ads')).status).toBe(outcome.status);
      expect(owned.has('remove_ads'), outcome.status).toBe(false);
    }
    store.next = 'throw';
    expect((await owned.buy('remove_ads')).status, 'a store that throws is a failure, not a crash').toBe('failed');
    expect(owned.has('remove_ads')).toBe(false);
    expect(storage.keys().filter((k) => k.startsWith(ENTITLEMENTS_KEY))).toEqual([]);
  });

  it('a store that says it purchased something else does not grant what was asked for, and a product this build does not sell is not granted at all', async () => {
    const { owned, store } = await make();
    store.next = { status: 'purchased', id: 'remove_ads' };
    // (what was asked was another id: the cast stands for a product that a later build will sell)
    expect((await owned.buy('something_else' as never)).status).toBe('purchased');
    expect(owned.has('remove_ads'), 'the grant is for the id that was asked for, and only if this build sells it').toBe(false);
  });

  it('a pending payment that the store settles later is granted when the store says so, with no action of the player', async () => {
    const { owned, store } = await make();
    store.next = { status: 'pending' };
    await owned.buy('remove_ads');
    expect(owned.has('remove_ads')).toBe(false);
    let told = 0;
    owned.onChange(() => void told++);
    store.grantLater('remove_ads');
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(owned.has('remove_ads')).toBe(true);
    expect(told).toBe(1);
  });

  it('a platform with no store sells nothing and says so', async () => {
    const { owned, store } = await make();
    store.present = false;
    expect(await owned.buy('remove_ads')).toEqual({ status: 'failed', reason: 'there is no store on this platform' });
    expect(await owned.restore()).toEqual([]);
    await owned.refresh();
    expect(store.calls).toEqual([]);
  });
});

describe('Entitlements: what is kept and what is taken away', () => {
  it('a complete answer of the store replaces the cache: a refund takes the product away', async () => {
    const { owned, store } = await make();
    await owned.buy('remove_ads');
    store.refund('remove_ads');
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(owned.has('remove_ads')).toBe(false);
  });

  it('a refresh brings what the account owns on another device, and a game that starts with an old cache is corrected by it', async () => {
    const { owned, store, again } = await make();
    store.account.add('remove_ads');
    expect(owned.has('remove_ads')).toBe(false);
    await owned.refresh();
    expect(owned.has('remove_ads')).toBe(true);
    store.account.delete('remove_ads');
    const next = await again();
    expect(next.has('remove_ads'), 'the old cache is what it knows at the start').toBe(true);
    await next.refresh();
    expect(next.has('remove_ads'), 'and the store corrects it').toBe(false);
  });

  it('a store that does not answer changes nothing: a phone with no signal never loses what it owns', async () => {
    const { owned, store, warnings } = await make();
    await owned.buy('remove_ads');
    store.online = false;
    await owned.refresh();
    expect(owned.has('remove_ads')).toBe(true);
    expect(await owned.restore()).toEqual(['remove_ads']);
    expect(owned.has('remove_ads')).toBe(true);
    expect(warnings.length, 'said once, not at every attempt').toBe(1);
  });

  it('restoring purchases grants what the store says and nothing else', async () => {
    const { owned, store } = await make();
    expect(await owned.restore()).toEqual([]);
    store.account.add('remove_ads');
    expect(await owned.restore()).toEqual(['remove_ads']);
    expect(owned.has('remove_ads')).toBe(true);
    expect(store.calls.filter((c) => c === 'restore').length).toBe(2);
  });

  it('listens to the store while it runs, and stops when it is stopped', async () => {
    const { owned, store } = await make();
    expect(store.listening).toBe(1);
    owned.stop();
    expect(store.listening).toBe(0);
    store.grantLater('remove_ads');
    await new Promise((r) => setTimeout(r, 0));
    expect(owned.has('remove_ads'), 'nothing is applied after it is stopped').toBe(false);
  });

  it('deleting the player\'s data removes the cache and nothing else: the store still knows, and the next refresh brings it back', async () => {
    const { owned, store, again } = await make();
    await owned.buy('remove_ads');
    await owned.forget();
    expect(owned.has('remove_ads')).toBe(false);
    expect((await again()).has('remove_ads'), 'nothing is left in the storage').toBe(false);
    await owned.refresh();
    expect(owned.has('remove_ads'), 'the account still owns it').toBe(true);
    expect(store.account.has('remove_ads')).toBe(true);
  });
});

describe('Entitlements: a cache that cannot be trusted cannot break the game', () => {
  it('reads only what this build sells, each once, and nothing from a text that is not a cache', () => {
    expect(parseCache(JSON.stringify({ version: 1, owned: ['remove_ads', 'remove_ads', 'gold_coins', 7, null], checkedAt: 5 }))).toEqual({ version: 1, owned: ['remove_ads'], checkedAt: 5 });
    expect(parseCache(JSON.stringify({ version: 1, owned: ['remove_ads'], checkedAt: 'soon' }))!.checkedAt).toBe(0);
    for (const bad of ['', 'nonsense', '[]', 'null', JSON.stringify({ version: 2, owned: ['remove_ads'] }), JSON.stringify({ version: 1, owned: 'remove_ads' }), JSON.stringify({ owned: ['remove_ads'] })]) expect(parseCache(bad), bad).toBeNull();
  });

  it('starts with nothing when the cache is damaged, and keeps the damaged copy aside (the way every other saved thing does)', async () => {
    const storage = new MemoryStorage();
    await storage.set(ENTITLEMENTS_KEY, '{"version":1,"owned":["remove_ads"');
    const e = new Entitlements(storage, new FakeStore());
    await e.start();
    expect(e.has('remove_ads')).toBe(false);
    expect(storage.keys()).toContain(`${ENTITLEMENTS_KEY}.corrupt`);
  });

  it('a storage that refuses to write is said once and the purchase is kept for the session', async () => {
    const warnings: string[] = [];
    const storage = new (class extends MemoryStorage {
      override async set(): Promise<void> {
        throw new Error('storage full');
      }
    })();
    const e = new Entitlements(storage, new FakeStore(), { warn: (m) => void warnings.push(m) });
    await e.start();
    await e.buy('remove_ads');
    expect(e.has('remove_ads')).toBe(true);
    expect(warnings.length).toBeGreaterThan(0);
  });
});
