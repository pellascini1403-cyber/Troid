import type { AdOutcome, CloudSavePort, ConsentPort, ConsentStatus, HapticsPort, PlatformInfo, PurchaseOutcome, PurchasePort, RewardedAdPort } from './ports';

/**
 * WHAT THE WEB PAGE BINDS (docs/MOBILE-READINESS.md §3): the adapters of a platform that has nothing to sell, show, ask or sync. They are the truth, not a pretence: every `available()` says `false`, every answer says what happened ("there is nothing here") and not one
 * of them can be mistaken for a purchase or an ad — there is no `purchased` and no `rewarded` in this file. They make nothing up, hold no state and cost no byte of the cold start (a module nothing in `app/` imports is not part of a build).
 */
export const WEB_PLATFORM: PlatformInfo = { name: 'web', native: false };

export const noPurchases: PurchasePort = {
  available: () => false,
  products: async () => [],
  purchase: async (): Promise<PurchaseOutcome> => ({ status: 'failed', reason: 'there is no store on this platform' }),
  owned: async () => [],
  restore: async () => [],
  onChange: () => () => undefined,
};

export const noRewardedAds: RewardedAdPort = {
  ready: () => false,
  show: async (): Promise<AdOutcome> => ({ status: 'unavailable' }),
};

export const noConsent: ConsentPort = {
  available: () => false,
  // nothing is collected, so nothing is asked: the law has nothing to say about a use that does not exist
  status: (): ConsentStatus => 'not-required',
  request: async (): Promise<ConsentStatus> => 'not-required',
  revoke: async (): Promise<ConsentStatus> => 'not-required',
};

export const noCloudSave: CloudSavePort = {
  available: () => false,
  pull: async () => null,
  push: async () => {
    throw new Error('there is no cloud on this platform');
  },
};

export const noHaptics: HapticsPort = {
  available: () => false,
  impact: () => undefined,
};
