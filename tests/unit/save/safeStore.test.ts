import { describe, expect, it } from 'vitest';
import { CORRUPT_BUDGET, CORRUPT_COPIES, SafeStore } from '@/save/SafeStore';
import { MemoryStorage } from '@/save/StorageAdapter';
import { FlakyStorage } from '../../helpers/storage';

/**
 * The store both the settings and the progress are built on (docs/PROMPT6-LOG.md S24). Here with a trivial model — a number in
 * a text — to show that the safety belongs to the store and not to what is stored: another model gets it for free.
 */
const parse = (text: string): number | null => (/^\d+$/.test(text) ? Number(text) : null);
const make = (storage: MemoryStorage | FlakyStorage, warn?: (m: string) => void) => new SafeStore<number>(storage, { key: 'k', label: 'numbers', parse, ...(warn ? { warn } : {}) });

describe('SafeStore', () => {
  it('loads what the model accepts, and null when there is nothing', async () => {
    const storage = new MemoryStorage();
    expect(await make(storage).load()).toBeNull();
    await storage.set('k', '42');
    expect(await make(storage).load()).toBe(42);
  });

  it('keeps a text the model refuses as `.corrupt` and falls back to a good `.bak`; the messages name what is stored', async () => {
    const storage = new MemoryStorage();
    await storage.set('k', 'oops');
    await storage.set('k.bak', '7');
    const said: string[] = [];
    expect(await make(storage, (m) => said.push(m)).load()).toBe(7);
    expect(await storage.get('k.corrupt')).toBe('oops');
    expect(await storage.get('k')).toBe('7');
    expect(said).toEqual(['the saved numbers are unreadable; they are kept as "k.corrupt"']);
  });

  it('writes in order, reads back, removes the backup, and skips a write of what is already there', async () => {
    const storage = new FlakyStorage();
    const store = make(storage);
    await Promise.all([store.write('1'), store.write('2'), store.write('3')]);
    expect(await storage.get('k')).toBe('3');
    expect(await storage.get('k.bak')).toBeNull();
    const sets = storage.log.length;
    expect(await store.write('3')).toBe(true);
    expect(storage.log.length).toBe(sets);
  });

  it('a model that refuses the previous copy never lets it replace the backup', async () => {
    const storage = new MemoryStorage();
    await storage.set('k.bak', '5');
    await storage.set('k', 'half-writ');
    expect(await make(storage).write('6')).toBe(true);
    expect(await storage.get('k.bak')).toBe('5');
  });

  it('erase removes the value and both copies, after the writes already asked for; and `flush` waits', async () => {
    const storage = new MemoryStorage();
    const store = make(storage);
    void store.write('1');
    await storage.set('k.bak', '0');
    await storage.set('k.corrupt', 'x');
    expect(await store.erase()).toBe(true);
    await store.flush();
    expect(storage.keys()).toEqual([]);
  });

  it('never throws: a storage that fails to read, write or remove is a warning (one), not an exception', async () => {
    const storage = new FlakyStorage();
    storage.failing = new Set(['get', 'set', 'remove']);
    const said: string[] = [];
    const store = make(storage, (m) => said.push(m));
    expect(await store.load()).toBeNull();
    expect(await store.write('1')).toBe(false);
    expect(await store.erase()).toBe(false);
    expect(said).toHaveLength(1);
  });
});

describe('SafeStore.writeGuarded: a write that asks what it would replace', () => {
  it('writes when the guard agrees with what is stored now, and is given the value as the model reads it (null: nothing, or nothing readable)', async () => {
    const storage = new MemoryStorage();
    const store = make(storage);
    const seen: Array<number | null> = [];
    expect(await store.writeGuarded('5', (s) => (seen.push(s), true))).toBe('written');
    expect(await store.writeGuarded('6', (s) => (seen.push(s), true))).toBe('written');
    await storage.set('k', 'half-writ');
    expect(await store.writeGuarded('7', (s) => (seen.push(s), true))).toBe('written');
    expect(seen).toEqual([null, 5, null]);
    expect(await storage.get('k')).toBe('7');
  });

  it('a refusal touches NOTHING: not the value, not its backup, not a copy', async () => {
    const storage = new FlakyStorage();
    await storage.set('k', '9');
    const store = make(storage);
    const before = storage.log.length;
    expect(await store.writeGuarded('1', (s) => s === null)).toBe('conflict');
    expect(storage.log.length, 'it wrote nothing').toBe(before);
    expect(storage.keys()).toEqual(['k']);
    expect(await storage.get('k')).toBe('9');
  });

  it('asks at the moment of the write, after the writes already asked for: it sees what they left', async () => {
    const storage = new MemoryStorage();
    const store = make(storage);
    const first = store.write('3');
    const guarded = store.writeGuarded('4', (s) => s === 3);
    expect(await Promise.all([first, guarded])).toEqual([true, 'written']);
    expect(await storage.get('k')).toBe('4');
  });

  it('a storage that fails is "failed", not "conflict" and not a throw', async () => {
    const storage = new FlakyStorage();
    storage.failing.add('set');
    expect(await make(storage).writeGuarded('1', () => true)).toBe('failed');
  });

  it('the plain write is unchanged: it asks nothing and answers whether it reached the storage', async () => {
    const storage = new MemoryStorage();
    await storage.set('k', '9');
    expect(await make(storage).write('1')).toBe(true);
    expect(await storage.get('k')).toBe('1');
  });
});

describe('SafeStore.inspect: a look that changes nothing', () => {
  it('finds nothing, a good value, a value that had to be recovered from the backup, or only what cannot be read', async () => {
    const storage = new MemoryStorage();
    const store = make(storage);
    expect(await store.inspect()).toEqual({ state: 'empty' });
    await storage.set('k', '42');
    expect(await store.inspect()).toEqual({ state: 'ok', value: 42, recovered: false });
    await storage.set('k', 'oops');
    await storage.set('k.bak', '7');
    expect(await store.inspect()).toEqual({ state: 'ok', value: 7, recovered: true });
    await storage.set('k.bak', 'also oops');
    expect(await store.inspect()).toEqual({ state: 'damaged' });
  });

  it('a copy that a load filed as `.corrupt` still counts as something the player has: damaged, not empty', async () => {
    const storage = new MemoryStorage();
    await storage.set('k.corrupt', 'oops');
    expect(await make(storage).inspect()).toEqual({ state: 'damaged' });
  });

  it('writes NOTHING: not the `.corrupt` copy a load would make, nor the good backup put back in force', async () => {
    const storage = new FlakyStorage();
    await storage.inner.set('k', 'oops');
    await storage.inner.set('k.bak', '7');
    const before = JSON.stringify([...(['k', 'k.bak', 'k.corrupt'] as const)].map((k) => storage.inner.get(k)));
    await make(storage).inspect();
    expect(storage.log, 'no set, no remove').toEqual([]);
    expect(JSON.stringify([...(['k', 'k.bak', 'k.corrupt'] as const)].map((k) => storage.inner.get(k)))).toBe(before);
    expect(await storage.get('k.corrupt')).toBeNull();
  });

  it('looks AFTER the writes already asked for, so it sees the latest', async () => {
    const storage = new MemoryStorage();
    const store = make(storage);
    void store.write('1');
    void store.write('2');
    expect(await store.inspect()).toEqual({ state: 'ok', value: 2, recovered: false });
  });

  it('never throws: a storage that cannot be read is one that has nothing to show', async () => {
    const storage = new FlakyStorage();
    storage.failing = new Set(['get']);
    expect(await make(storage).inspect()).toEqual({ state: 'empty' });
  });
});

describe('SafeStore.restart: a new game here without losing what could not be read', () => {
  it('a good value and its backup go, on purpose (the caller has asked the player)', async () => {
    const storage = new MemoryStorage();
    await storage.set('k', '42');
    await storage.set('k.bak', '41');
    expect(await make(storage).restart()).toBe(true);
    expect(storage.keys()).toEqual([]);
  });

  it('an unreadable main copy is FILED as `.corrupt` first: a person can still recover it by hand', async () => {
    const storage = new MemoryStorage();
    await storage.set('k', 'half-writ');
    expect(await make(storage).restart()).toBe(true);
    expect(await storage.get('k')).toBeNull();
    expect(await storage.get('k.corrupt')).toBe('half-writ');
  });

  it('a copy already filed as damaged is not touched by it, but `erase` — a delete the player asked for by name — takes it too', async () => {
    const storage = new MemoryStorage();
    await storage.set('k.corrupt', 'old damage');
    await storage.set('k', '5');
    const store = make(storage);
    await store.restart();
    expect(await storage.get('k.corrupt')).toBe('old damage');
    await store.erase();
    expect(storage.keys()).toEqual([]);
  });

  it('runs after the writes already asked for (a late save cannot bring the old game back), and never throws', async () => {
    const storage = new MemoryStorage();
    const store = make(storage);
    void store.write('1');
    await store.restart();
    expect(storage.keys()).toEqual([]);
    const flaky = new FlakyStorage();
    flaky.failing = new Set(['get', 'set', 'remove']);
    expect(await make(flaky).restart()).toBe(false);
  });
});


/**
 * THE DAMAGED COPIES ARE ROTATED, NOT OVERWRITTEN (docs/PROMPT26-LOG.md F1.2). A load that cannot read `key` files it as `key.corrupt` — a person can still rescue it by hand. Until Prompt 26 a second damage was written
 * over the first, and with it went the only copy that could have been rescued. Now the three newest are kept (`.corrupt`, `.corrupt.1`, `.corrupt.2`), within a budget of room that the copies can never exceed (a save
 * is a few kilobytes; the copies must not be what stops the game from saving).
 */
describe('SafeStore: the damaged copies', () => {
  /** What is stored as damage, newest first. */
  const damaged = async (storage: MemoryStorage | FlakyStorage): Promise<Array<string | null>> => [await storage.get('k.corrupt'), await storage.get('k.corrupt.1'), await storage.get('k.corrupt.2')];
  /** A load that meets `text` where the value should be (the page found it so, and has no backup to fall back on). */
  const meet = async (storage: MemoryStorage | FlakyStorage, text: string): Promise<void> => {
    await storage.set('k', text);
    await make(storage).load();
  };

  it('keeps the three newest damages, newest first: the second one no longer destroys the first', async () => {
    const storage = new MemoryStorage();
    await meet(storage, 'first');
    expect(await damaged(storage)).toEqual(['first', null, null]);
    await meet(storage, 'second');
    expect(await damaged(storage)).toEqual(['second', 'first', null]);
    await meet(storage, 'third');
    expect(await damaged(storage)).toEqual(['third', 'second', 'first']);
  });

  it('a fourth damage pushes out the oldest and nothing else', async () => {
    const storage = new MemoryStorage();
    for (const t of ['a1', 'b2', 'c3', 'd4']) await meet(storage, t);
    expect(await damaged(storage)).toEqual(['d4', 'c3', 'b2']);
    expect(storage.keys().filter((k) => k.startsWith('k.corrupt'))).toEqual(['k.corrupt', 'k.corrupt.1', 'k.corrupt.2']);
  });

  it('meeting the same damage again changes nothing (a boot that finds it every time must not push the older copies out)', async () => {
    const storage = new MemoryStorage();
    await meet(storage, 'older');
    await meet(storage, 'newer');
    for (let i = 0; i < 6; i++) await make(storage).load(); // the main copy is still the same damaged text, and there is no backup
    expect(await damaged(storage)).toEqual(['newer', 'older', null]);
  });

  it('a damage that equals an older copy moves to the top without duplicating it', async () => {
    const storage = new MemoryStorage();
    await meet(storage, 'x1');
    await meet(storage, 'y2');
    await meet(storage, 'x1');
    expect(await damaged(storage)).toEqual(['x1', 'y2', null]);
  });

  it('keeps the newest whatever its size, and the older ones only while all of them fit in the budget', async () => {
    const storage = new MemoryStorage();
    await meet(storage, `small ${'a'.repeat(1000)}`);
    await meet(storage, `big ${'b'.repeat(CORRUPT_BUDGET - 100)}`);
    const [newest, older] = await damaged(storage);
    expect(newest!.startsWith('big')).toBe(true);
    expect(older, 'the small one no longer fits next to it').toBeNull();
    const huge = `huge ${'c'.repeat(CORRUPT_BUDGET * 2)}`;
    await meet(storage, huge);
    expect(await storage.get('k.corrupt'), 'a text that is larger than the whole budget is still never thrown away').toBe(huge);
    expect(storage.keys().filter((k) => k.startsWith('k.corrupt'))).toEqual(['k.corrupt']);
  });

  it('never takes more than the budget and three copies, whatever the damages that come (a seeded run of two hundred)', async () => {
    const storage = new MemoryStorage();
    let seed = 12345;
    const rnd = (): number => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    let last = '';
    for (let i = 0; i < 200; i++) {
      last = `d${i}:${'z'.repeat(Math.floor(rnd() * rnd() * CORRUPT_BUDGET * 0.8))}`;
      await meet(storage, last);
      const held = (await damaged(storage)).filter((x): x is string => x !== null);
      expect(held.length).toBeLessThanOrEqual(CORRUPT_COPIES);
      expect(held[0], 'the newest is the damage that was just met').toBe(last);
      if (held.length > 1) expect(held.reduce((n, x) => n + x.length, 0), 'together they fit').toBeLessThanOrEqual(CORRUPT_BUDGET);
    }
  });

  it('recovers the game from the backup and still keeps every damage that came before (truncated saves, one after another)', async () => {
    const storage = new MemoryStorage();
    for (const [i, torn] of ['12x', 'x3', 'oops'].entries()) {
      await storage.set('k', torn);
      await storage.set('k.bak', String(40 + i));
      expect(await make(storage).load(), 'the game comes back from the good backup').toBe(40 + i);
      expect(await storage.get('k')).toBe(String(40 + i));
    }
    expect(await damaged(storage)).toEqual(['oops', 'x3', '12x']);
  });

  it('a valid save and the backup it leaves are never touched by the rotation (nothing is filed for a value the model accepts)', async () => {
    const storage = new MemoryStorage();
    await storage.set('k', '42');
    await storage.set('k.bak', '41');
    expect(await make(storage).load()).toBe(42);
    expect(storage.keys()).toEqual(['k', 'k.bak']);
  });

  it('a value of a version this build does not know is set aside the same way, and survives the damages that follow it', async () => {
    const storage = new MemoryStorage();
    await meet(storage, 'v9:from-a-newer-game');
    await meet(storage, 'junk');
    await meet(storage, 'more-junk');
    expect(await damaged(storage)).toEqual(['more-junk', 'junk', 'v9:from-a-newer-game']);
  });

  it('a storage that refuses in the middle of the rotation never throws and never loses the damage that was just met', async () => {
    for (let fail = 1; fail <= 8; fail++) {
      const storage = new FlakyStorage();
      await meet(storage, 'p1');
      await meet(storage, 'p2');
      await storage.set('k', 'p3');
      storage.failSetNumber = storage.log.filter((l) => l.startsWith('set')).length + fail; // the n-th write from now on refuses, once
      await expect(make(storage).load(), `refusing write ${fail}`).resolves.toBeNull();
      expect(await storage.get('k.corrupt'), `refusing write ${fail}: the newest is the one just met`).toBe('p3');
    }
  });

  it('is cut at ANY moment of the rotation (the page closed) and the two newest copies are still there', async () => {
    // a storage that dies after n operations: everything it is asked afterwards throws
    for (let alive = 0; alive <= 10; alive++) {
      const inner = new MemoryStorage();
      await meet(inner, 'old1');
      await meet(inner, 'old2');
      await meet(inner, 'old3');
      await inner.set('k', 'new4');
      let ops = 0;
      const dying = {
        get: async (key: string): Promise<string | null> => (++ops > alive ? Promise.reject(new Error('the page is gone')) : inner.get(key)),
        set: async (key: string, value: string): Promise<void> => (++ops > alive ? Promise.reject(new Error('the page is gone')) : inner.set(key, value)),
        remove: async (key: string): Promise<void> => (++ops > alive ? Promise.reject(new Error('the page is gone')) : inner.remove(key)),
      };
      await make(dying as unknown as MemoryStorage).load(); // never throws, whatever the moment
      const left = new Set((await damaged(inner)).filter((x): x is string => x !== null));
      expect(left.has('old3') && left.has('old2'), `cut after ${alive} operations: the two newest of before are still there (${[...left].join(', ')})`).toBe(true);
    }
  });

  it('`restart` files an unreadable main copy the same way, and `erase` takes every copy', async () => {
    const storage = new MemoryStorage();
    await meet(storage, 'x1');
    await storage.set('k', 'y2');
    await make(storage).restart();
    expect(await damaged(storage)).toEqual(['y2', 'x1', null]);
    await make(storage).erase();
    expect(storage.keys()).toEqual([]);
  });

  it('looking (`inspect`) still writes nothing, with copies filed or not', async () => {
    const storage = new FlakyStorage();
    await meet(storage, 'oops');
    storage.log.length = 0;
    await storage.inner.set('k', 'other-damage');
    await make(storage).inspect();
    expect(storage.log, 'no set, no remove').toEqual([]);
  });
});
