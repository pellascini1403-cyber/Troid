import { describe, expect, it } from 'vitest';
import { ENTITLEMENT_IDS, type PurchasePort } from '@/platform';

/**
 * WHAT ANY PURCHASE ADAPTER MUST BE (docs/MOBILE-READINESS.md §3.1): the rules of `src/platform/ports.ts` that a real adapter — the one that will talk to StoreKit, to Play Billing, through a plugin — has to answer to, as a suite it is handed. The null adapter and the
 * fake store pass it today; an adapter that fails it is not an adapter of this game. (It checks the shape of the answers, never a purchase: a real one is tried by hand with the store's own test accounts.)
 */
export function purchasePortContract(name: string, make: () => PurchasePort): void {
  describe(`purchase port contract: ${name}`, () => {
    it('says whether it can sell, and does not throw to say so', () => {
      expect(typeof make().available()).toBe('boolean');
    });

    it('names only the products this game sells, each with the price as a string for the player to read', async () => {
      const port = make();
      const products = await port.products().catch(() => []);
      for (const p of products) {
        expect(ENTITLEMENT_IDS, p.id).toContain(p.id);
        expect(typeof p.price).toBe('string');
        expect(p.price.length, 'the price is the store\'s own text, never empty').toBeGreaterThan(0);
      }
    });

    it('owns only products this game sells, and each once', async () => {
      const owned = await make().owned().catch(() => []);
      for (const id of owned) expect(ENTITLEMENT_IDS).toContain(id);
      expect(new Set(owned).size).toBe(owned.length);
    });

    it('a port that cannot sell never says that something was purchased', async () => {
      const port = make();
      if (port.available()) return;
      const outcome = await port.purchase('remove_ads').catch(() => ({ status: 'failed' as const }));
      expect(outcome.status).not.toBe('purchased');
      expect(await port.owned().catch(() => [])).toEqual([]);
    });

    it('answers every outcome with one of the four the game knows, and a failure with its reason', async () => {
      const outcome = await make().purchase('remove_ads').catch((e: Error) => ({ status: 'failed' as const, reason: e.message }));
      expect(['purchased', 'cancelled', 'pending', 'failed']).toContain(outcome.status);
      if (outcome.status === 'failed') expect(outcome.reason.length).toBeGreaterThan(0);
      if (outcome.status === 'purchased') expect(outcome.id).toBe('remove_ads');
    });

    it('lets a listener go, as many times as it is asked', () => {
      const port = make();
      const off = port.onChange(() => undefined);
      expect(() => {
        off();
        off();
      }).not.toThrow();
    });
  });
}
