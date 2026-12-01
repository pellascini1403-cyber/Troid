import { describe, expect, it } from 'vitest';
import { defaultsFor, defaultSettings, serializeSettings } from '@/save/SettingsData';
import { SettingsStore } from '@/save/SettingsStore';
import { MemoryStorage } from '@/save/StorageAdapter';
import { FlakyStorage } from '../../helpers/storage';

/**
 * The settings store (docs/ARCHITECTURE-2D.md §11): safe writes (`.bak` → new → read back → drop the `.bak`), loading that falls
 * back from the main copy to the backup to the defaults while KEEPING what it could not read, and a platform that misbehaves
 * (private browsing, a full disk, a write that is lost) never takes the game down.
 */
const KEY = 'troid.settings';
const warnings = (): { list: string[]; warn: (m: string) => void } => {
  const list: string[] = [];
  return { list, warn: (m) => void list.push(m) };
};
const saved = (language: string, scale = 1): string => serializeSettings({ ...defaultSettings(), language, touch: { ...defaultSettings().touch, scale } });
/** What version 1 of the game wrote (before S30): it must still load. */
const savedV1 = (language: string, scale = 1): string => JSON.stringify({ version: 1, language, touch: { scale, opacity: 1 } });

describe('loading', () => {
  it('nothing saved: the defaults, and nothing is written (a new player leaves no trace until they change something)', async () => {
    const storage = new MemoryStorage();
    const store = new SettingsStore(storage);
    expect(await store.load()).toEqual(defaultSettings());
    expect(storage.keys()).toEqual([]);
  });

  it('a player who has chosen nothing gets what the system asks for — a system that wants less motion: no camera shake, no flashes — and nothing is written for it', async () => {
    const storage = new MemoryStorage();
    const store = new SettingsStore(storage, { defaults: () => defaultsFor({ reducedMotion: true }) });
    const s = await store.load();
    expect(s.accessibility).toEqual({ reduceFlashes: true, reduceShake: true, hudScale: 1, textScale: 1, toggleCrouch: false, monoAudio: false });
    expect(storage.keys()).toEqual([]);
    expect(defaultsFor({ reducedMotion: false })).toEqual(defaultSettings());
  });

  it('…but never over what the player saved: a game that was set to flash and shake stays so on a system that asks for less', async () => {
    const storage = new MemoryStorage();
    await storage.set(KEY, serializeSettings({ ...defaultSettings(), language: 'es', accessibility: { reduceFlashes: false, reduceShake: false, hudScale: 1.2, textScale: 1, toggleCrouch: false, monoAudio: false } }));
    const store = new SettingsStore(storage, { defaults: () => defaultsFor({ reducedMotion: true }) });
    const s = await store.load();
    expect(s.accessibility).toEqual({ reduceFlashes: false, reduceShake: false, hudScale: 1.2, textScale: 1, toggleCrouch: false, monoAudio: false });
    expect(s.language).toBe('es');
  });

  it('…and a file that cannot be read is the system\'s defaults (the unreadable one is kept aside, as ever), not the plain ones', async () => {
    const storage = new MemoryStorage();
    await storage.set(KEY, '{"version":');
    const w = warnings();
    const store = new SettingsStore(storage, { warn: w.warn, defaults: () => defaultsFor({ reducedMotion: true }) });
    expect((await store.load()).accessibility.reduceShake).toBe(true);
    expect(await storage.get(`${KEY}.corrupt`)).toBe('{"version":');
  });

  it('a saved value is the one in force', async () => {
    const storage = new MemoryStorage();
    await storage.set(KEY, saved('es', 1.2));
    const store = new SettingsStore(storage);
    const s = await store.load();
    expect(s.language).toBe('es');
    expect(s.touch.scale).toBe(1.2);
    expect(store.value).toBe(s);
  });

  it('a value written by the first version of the game loads: what it held is kept and what is new arrives with its defaults (S30)', async () => {
    const storage = new MemoryStorage();
    await storage.set(KEY, savedV1('es', 1.3));
    const store = new SettingsStore(storage);
    const s = await store.load();
    expect(s).toEqual({ ...defaultSettings(), language: 'es', touch: { ...defaultSettings().touch, scale: 1.3 } });
    expect(await storage.get(`${KEY}.corrupt`), 'an old file is not a damaged one').toBeNull();
  });

  it('an unreadable main copy is KEPT as `.corrupt` and the backup takes over (and the main copy is put right)', async () => {
    const storage = new MemoryStorage();
    await storage.set(KEY, '{"version":1,"lang');
    await storage.set(`${KEY}.bak`, saved('en'));
    const w = warnings();
    const store = new SettingsStore(storage, { warn: w.warn });
    expect((await store.load()).language).toBe('en');
    expect(await storage.get(`${KEY}.corrupt`)).toBe('{"version":1,"lang');
    expect(await storage.get(KEY)).toBe(saved('en')); // healed
    expect(w.list).toHaveLength(1);
    expect(w.list[0]).toContain('.corrupt');
  });

  it('unreadable main copy and no backup: the defaults, and the damaged text is still kept', async () => {
    const storage = new MemoryStorage();
    await storage.set(KEY, 'not json');
    const store = new SettingsStore(storage);
    expect(await store.load()).toEqual(defaultSettings());
    expect(await storage.get(`${KEY}.corrupt`)).toBe('not json');
  });

  it('a value from a LATER game is not read, not overwritten silently: it is kept aside and the defaults are used', async () => {
    const storage = new MemoryStorage();
    const future = '{"version":8,"language":"fr","hologram":true}';
    await storage.set(KEY, future);
    const store = new SettingsStore(storage);
    expect(await store.load()).toEqual(defaultSettings());
    expect(await storage.get(`${KEY}.corrupt`)).toBe(future);
  });

  it('both copies unreadable: the defaults; a damaged backup is simply ignored', async () => {
    const storage = new MemoryStorage();
    await storage.set(KEY, '[');
    await storage.set(`${KEY}.bak`, '{');
    expect(await new SettingsStore(storage).load()).toEqual(defaultSettings());
  });

  it('a storage that refuses to be read (private browsing) gives the defaults and one warning, never an exception', async () => {
    const storage = new FlakyStorage();
    storage.failing.add('get');
    const w = warnings();
    const store = new SettingsStore(storage, { warn: w.warn });
    await expect(store.load()).resolves.toEqual(defaultSettings());
    expect(w.list).toHaveLength(1);
  });
});

describe('saving', () => {
  it('a change is applied at once and written: the text is exactly the repaired settings', async () => {
    const storage = new MemoryStorage();
    const store = new SettingsStore(storage);
    await store.load();
    const done = store.update({ language: 'es' });
    expect(store.value.language).toBe('es'); // before the write finishes
    expect(await done).toBe(true);
    expect(JSON.parse((await storage.get(KEY)) ?? '')).toEqual({ ...defaultSettings(), language: 'es' });
  });

  it('a patch changes only what it names: the touch settings merge field by field', async () => {
    const store = new SettingsStore(new MemoryStorage());
    await store.load();
    await store.update({ language: 'en', touch: { scale: 1.3 } });
    await store.update({ touch: { opacity: 0.5 } });
    expect(store.value).toEqual({ ...defaultSettings(), language: 'en', touch: { ...defaultSettings().touch, scale: 1.3, opacity: 0.5 } });
    await store.update({ language: null });
    expect(store.value.language).toBeNull();
  });

  it('a bad value is repaired on the way in: the interface and the storage never see it', async () => {
    const storage = new MemoryStorage();
    const store = new SettingsStore(storage);
    await store.load();
    await store.update({ touch: { scale: 50, opacity: -2 }, language: 'xx-YY' });
    expect(store.value).toEqual({ ...defaultSettings(), language: null, touch: { ...defaultSettings().touch, scale: 1.4, opacity: 0.3 } });
    expect(JSON.parse((await storage.get(KEY)) ?? '').touch).toEqual({ ...defaultSettings().touch, scale: 1.4, opacity: 0.3 });
  });

  it('the volume, the quality, the keys and the place of each touch button are saved and merge like the rest (S30, docs/PROMPT15-LOG.md)', async () => {
    const storage = new MemoryStorage();
    const store = new SettingsStore(storage);
    await store.load();
    await store.update({ volume: { master: 0.35 }, quality: 'low' });
    await store.update({ keys: { attack: 'KeyF' }, touch: { buttons: { attack: { x: 0.2, y: 0.7, scale: 1.1 } } } });
    await store.update({ touch: { scale: 1.25 } });
    const want = { ...defaultSettings(), volume: { ...defaultSettings().volume, master: 0.35 }, quality: 'low', keys: { attack: 'KeyF' }, touch: { ...defaultSettings().touch, scale: 1.25, buttons: { attack: { x: 0.2, y: 0.7, scale: 1.1 } } } };
    expect(store.value).toEqual(want);
    expect(JSON.parse((await storage.get(KEY)) ?? '')).toEqual(want);
    // and a new store reads it back as it was
    expect(await new SettingsStore(storage).load()).toEqual(want);
  });

  it('a patch of the buttons REPLACES the map too: restoring the defaults is `{}`, and a button that is not in the new map is where the design has it', async () => {
    const store = new SettingsStore(new MemoryStorage());
    await store.load();
    await store.update({ touch: { buttons: { attack: { x: 0.2, y: 0.7, scale: 1 }, dash: { x: 0.3, y: 0.8, scale: 1 } } } });
    await store.update({ touch: { opacity: 0.5 } });
    expect(Object.keys(store.value.touch.buttons), 'another change of the touch settings keeps them').toEqual(['attack', 'dash']);
    await store.update({ touch: { buttons: { dash: { x: 0.3, y: 0.8, scale: 1 } } } });
    expect(Object.keys(store.value.touch.buttons)).toEqual(['dash']);
    await store.update({ touch: { buttons: {} } });
    expect(store.value.touch.buttons).toEqual({});
  });

  it('a patch of the keys REPLACES the map (the menu decides swaps): a second map does not keep what the first one had', async () => {
    const store = new SettingsStore(new MemoryStorage());
    await store.load();
    await store.update({ keys: { attack: 'KeyF', dash: 'KeyG' } });
    await store.update({ keys: { dash: 'KeyG' } });
    expect(store.value.keys).toEqual({ dash: 'KeyG' });
    await store.update({ keys: {} });
    expect(store.value.keys).toEqual({});
  });

  it('bad values of the new settings are repaired on the way in as well: a volume out of range, a quality nobody offers, a reserved key, a button outside the screen', async () => {
    const storage = new MemoryStorage();
    const store = new SettingsStore(storage);
    await store.load();
    await store.update({ volume: { master: 7, music: -1, sfx: Number.NaN, ambience: 0.25 }, quality: 'ultra' as never, keys: { attack: 'KeyD', jump: 'Tab', dash: 'KeyG' }, touch: { buttons: { attack: { x: -3, y: 9, scale: 99 }, dash: { x: Number.NaN, y: 0.5, scale: 1 } } } });
    expect(store.value.volume).toEqual({ master: 1, music: 0, sfx: 0.9, ambience: 0.25 });
    expect(store.value.quality).toBe('auto');
    expect(store.value.keys, 'KeyD is movement and Tab is the browser\'s').toEqual({ dash: 'KeyG' });
    expect(store.value.touch.buttons, 'the one outside the screen is held inside it, the one with no place is not placed').toEqual({ attack: { x: 0, y: 1, scale: 1.5 } });
    expect(JSON.parse((await storage.get(KEY)) ?? '')).toEqual(store.value);
  });

  it('the write order is `.bak` ← previous, main ← new, read back, drop the `.bak`: nothing is left over when it all goes well', async () => {
    const storage = new FlakyStorage();
    const store = new SettingsStore(storage);
    await store.load();
    await store.update({ language: 'es' });
    storage.log.length = 0;
    await store.update({ language: 'en' });
    expect(storage.log).toEqual([`set ${KEY}.bak`, `set ${KEY}`, `remove ${KEY}.bak`]);
    expect(storage.inner.keys()).toEqual([KEY]);
  });

  it('the first write of all has nothing to back up', async () => {
    const storage = new FlakyStorage();
    const store = new SettingsStore(storage);
    await store.load();
    await store.update({ language: 'es' });
    expect(storage.log).toEqual([`set ${KEY}`]);
  });

  it('writing the same thing again writes NOTHING: what is stored is already right, so there is nothing to put at risk (S20)', async () => {
    const storage = new FlakyStorage();
    const store = new SettingsStore(storage);
    await store.load();
    await store.update({ language: 'es' });
    storage.log.length = 0;
    expect(await store.update({ language: 'es' })).toBe(true); // it IS saved
    expect(storage.log).toEqual([]); // (found by the persistence soak: a rewrite that stopped halfway destroyed the only copy)
  });

  it('a backup that does not land (silently lost) leaves the main file untouched, and a damaged main never replaces the good backup (S20)', async () => {
    const storage = new FlakyStorage();
    const store = new SettingsStore(storage);
    await store.load();
    await store.update({ language: 'es' });
    // 1 · the backup write is lost: nothing is changed, the main file keeps the good value
    storage.dropSets = true;
    expect(await store.update({ language: 'en' })).toBe(false);
    storage.dropSets = false;
    expect(await storage.inner.get(KEY)).toContain('"es"');
    // 2 · a damaged main file (a write that stopped halfway) is not copied over the good backup
    await storage.inner.set(`${KEY}.bak`, JSON.stringify({ version: 1, language: 'es', touch: { scale: 1, opacity: 1 } }));
    await storage.inner.set(KEY, '{"version":1,"lang');
    expect(await store.update({ language: 'en' })).toBe(true);
    expect(await storage.inner.get(`${KEY}.bak`)).toContain('"es"'); // the good copy was not replaced by the damaged text
    expect(await storage.inner.get(KEY)).toContain('"en"');
  });

  it('two quick changes reach the storage in order and the last one wins', async () => {
    const storage = new MemoryStorage();
    const store = new SettingsStore(storage);
    await store.load();
    const a = store.update({ language: 'es' });
    const b = store.update({ language: 'en' });
    const c = store.update({ touch: { scale: 1.1 } });
    expect(await Promise.all([a, b, c])).toEqual([true, true, true]);
    expect(JSON.parse((await storage.get(KEY)) ?? '')).toEqual({ ...defaultSettings(), language: 'en', touch: { ...defaultSettings().touch, scale: 1.1 } });
  });

  it('`changed` announces every change, with the new settings', async () => {
    const store = new SettingsStore(new MemoryStorage());
    await store.load();
    const seen: Array<string | null> = [];
    store.changed.subscribe((s) => void seen.push(s.language));
    await store.update({ language: 'es' });
    await store.update({ language: 'en' });
    expect(seen).toEqual(['es', 'en']);
  });

  it('`flush` waits for every write asked for so far', async () => {
    const storage = new MemoryStorage();
    const store = new SettingsStore(storage);
    await store.load();
    void store.update({ language: 'es' });
    void store.update({ touch: { opacity: 0.4 } });
    await store.flush();
    expect(JSON.parse((await storage.get(KEY)) ?? '')).toMatchObject({ language: 'es', touch: { opacity: 0.4 } });
  });
});

describe('a storage that misbehaves never takes the game down', () => {
  it('writes that throw (a full disk, private browsing): `update` resolves false, the game keeps the new value, one warning', async () => {
    const storage = new FlakyStorage();
    storage.failing.add('set');
    const w = warnings();
    const store = new SettingsStore(storage, { warn: w.warn });
    await store.load();
    expect(await store.update({ language: 'es' })).toBe(false);
    expect(await store.update({ language: 'en' })).toBe(false);
    expect(store.value.language).toBe('en');
    expect(w.list).toHaveLength(1);
  });

  it('a write that is silently LOST is noticed when it is read back: false, and the previous copy stays as the backup', async () => {
    const storage = new FlakyStorage();
    const store = new SettingsStore(storage);
    await store.load();
    await store.update({ language: 'es' });
    const good = await storage.get(KEY);
    storage.dropSets = true;
    const w = warnings();
    const lossy = new SettingsStore(storage, { warn: w.warn });
    await lossy.load();
    expect(await lossy.update({ language: 'en' })).toBe(false);
    expect(await storage.get(KEY)).toBe(good); // the main copy is untouched
    expect(w.list[0]).toContain('read back');
  });

  it('a write interrupted between the backup and the main copy leaves a good copy: the next load finds it', async () => {
    const storage = new FlakyStorage();
    const first = new SettingsStore(storage);
    await first.load();
    await first.update({ language: 'es' });
    storage.failSetNumber = 3; // the 1st update was set #1; the 2nd: set bak (#2) works, set main (#3) fails — power lost after the backup
    const second = new SettingsStore(storage);
    await second.load();
    expect(await second.update({ language: 'en' })).toBe(false);
    const next = new SettingsStore(storage);
    expect((await next.load()).language).toBe('es'); // the previous value, intact in the main copy (and in the `.bak`)
  });

  it('a `remove` that fails after a good write is not a failed save: the value is there, the leftover backup is harmless', async () => {
    const storage = new FlakyStorage();
    const store = new SettingsStore(storage);
    await store.load();
    await store.update({ language: 'es' });
    storage.failing.add('remove');
    const result = await store.update({ language: 'en' });
    expect(result).toBe(false); // reported, because the contract (nothing left over) was not met
    expect((await new SettingsStore(storage).load()).language).toBe('en');
  });
});
