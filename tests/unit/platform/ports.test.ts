import { describe, expect, it } from 'vitest';
import { ENTITLEMENT_IDS, NEVER_SYNCED, noCloudSave, noConsent, noHaptics, noPurchases, noRewardedAds, syncVerdict, WEB_PLATFORM } from '@/platform';
import { FakeStore } from '../../helpers/fakeStore';
import { purchasePortContract } from '../../helpers/portContracts';

/**
 * THE PORTS OF THE PLATFORM (docs/PROMPT26-LOG.md F5, docs/MOBILE-READINESS.md §3): what the web page binds — the adapters of a platform that has nothing to sell, show, ask or sync — and the one rule of cloud saves that can be written before there is a cloud.
 */
purchasePortContract('the web page (nothing to buy)', () => noPurchases);
purchasePortContract('the fake store of the tests', () => new FakeStore());

describe('what the web page binds: the truth about a platform with nothing on it', () => {
  it('the platform is the web, not a native shell', () => {
    expect(WEB_PLATFORM).toEqual({ name: 'web', native: false });
  });

  it('sells nothing, says so, and can never be taken for a purchase', async () => {
    expect(noPurchases.available()).toBe(false);
    expect(await noPurchases.products()).toEqual([]);
    expect(await noPurchases.owned()).toEqual([]);
    expect(await noPurchases.restore()).toEqual([]);
    expect(await noPurchases.purchase('remove_ads')).toEqual({ status: 'failed', reason: 'there is no store on this platform' });
    expect(() => noPurchases.onChange(() => undefined)()).not.toThrow();
  });

  it('shows no ad and offers none, at any moment of the game', async () => {
    for (const placement of ['defeat', 'shrine'] as const) {
      expect(noRewardedAds.ready(placement)).toBe(false);
      expect(await noRewardedAds.show(placement)).toEqual({ status: 'unavailable' });
    }
  });

  it('asks nothing of the player, because nothing is collected', async () => {
    expect(noConsent.available()).toBe(false);
    for (const purpose of ['ads-personalization', 'analytics'] as const) {
      expect(noConsent.status(purpose)).toBe('not-required');
      expect(await noConsent.request(purpose)).toBe('not-required');
      expect(await noConsent.revoke(purpose)).toBe('not-required');
    }
  });

  it('holds no cloud save, and a push into nothing is a failure that leaves the local save alone', async () => {
    expect(noCloudSave.available()).toBe(false);
    expect(await noCloudSave.pull(1)).toBeNull();
    await expect(noCloudSave.push(1, '{}', 1)).rejects.toThrow(/no cloud/);
  });

  it('makes nothing felt', () => {
    expect(noHaptics.available()).toBe(false);
    expect(() => noHaptics.impact('heavy')).not.toThrow();
  });

  it('the game sells one product so far, and a new one is a new id', () => {
    expect(ENTITLEMENT_IDS).toEqual(['remove_ads']);
  });
});

describe('syncVerdict: two copies of a saved game and the point where they last agreed', () => {
  const base = { revision: 4, savedAt: 1000 };

  it('the same write is the same, and so is a pair that neither side has moved since they agreed', () => {
    expect(syncVerdict({ savedAt: 1000 }, { savedAt: 1000, revision: 4 }, base)).toBe('same');
    expect(syncVerdict({ savedAt: 1000 }, { savedAt: 900, revision: 4 }, base)).toBe('same');
    expect(syncVerdict({ savedAt: 2000 }, { savedAt: 2000, revision: 5 }, base), 'a push that went through and was not recorded').toBe('same');
  });

  it('only this device has played since: the local copy is newer, and nobody is asked', () => {
    expect(syncVerdict({ savedAt: 2500 }, { savedAt: 1000, revision: 4 }, base)).toBe('local-newer');
  });

  it('only the cloud has moved since (another device played): the cloud copy is newer', () => {
    expect(syncVerdict({ savedAt: 1000 }, { savedAt: 3000, revision: 5 }, base)).toBe('remote-newer');
  });

  it('both have moved: diverged — and a later clock is no proof of anything, whichever way it points', () => {
    expect(syncVerdict({ savedAt: 2500 }, { savedAt: 3000, revision: 5 }, base)).toBe('diverged');
    expect(syncVerdict({ savedAt: 3500 }, { savedAt: 3000, revision: 5 }, base), 'the local clock being later does not make the local copy the one').toBe('diverged');
    expect(syncVerdict({ savedAt: 2000 }, { savedAt: 3000, revision: 5 }, base)).toBe('diverged');
  });

  it('a device that has never synced: an empty copy takes the cloud\'s (a new phone), and two played copies are the player\'s to choose between', () => {
    expect(syncVerdict({ savedAt: 0 }, { savedAt: 3000, revision: 2 }, NEVER_SYNCED)).toBe('remote-newer');
    expect(syncVerdict({ savedAt: 2000 }, { savedAt: 3000, revision: 2 }, NEVER_SYNCED)).toBe('diverged');
  });
});
