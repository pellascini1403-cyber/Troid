import { ENTITLEMENT_IDS, type EntitlementId, type PurchaseOutcome, type PurchasePort, type StoreProduct } from '@/platform';

/**
 * A FAKE STORE, FOR TESTS ONLY (docs/PROMPT26-LOG.md F5). It is not a simulation of any store and nothing in `src/` imports it: it is a purchase port whose answers a test dictates, so that the rules the game keeps around a store — what is granted, what is
 * taken away, what a failure leaves alone — can be proven without one. The price it names is a string a test chose; there is no money, no account and no receipt in it.
 */
export class FakeStore implements PurchasePort {
  /** What the (pretend) account owns. */
  account = new Set<EntitlementId>();
  /** Whether the pretend store answers; when it does not, every call that needs it rejects. */
  online = true;
  /** Whether the page has a store at all. */
  present = true;
  /** What the next `purchase` ends as (a test sets it): by default the player buys. */
  next: PurchaseOutcome | 'throw' | 'buy' = 'buy';
  readonly calls: string[] = [];
  private listeners = new Set<() => void>();

  available(): boolean {
    return this.present;
  }
  async products(): Promise<readonly StoreProduct[]> {
    this.calls.push('products');
    this.need();
    return ENTITLEMENT_IDS.map((id) => ({ id, price: '€1.99' }));
  }
  async purchase(id: EntitlementId): Promise<PurchaseOutcome> {
    this.calls.push(`purchase:${id}`);
    this.need();
    if (this.next === 'throw') throw new Error('the sheet could not be shown');
    if (this.next === 'buy') {
      this.account.add(id);
      return { status: 'purchased', id };
    }
    return this.next;
  }
  async owned(): Promise<readonly EntitlementId[]> {
    this.calls.push('owned');
    this.need();
    return [...this.account];
  }
  async restore(): Promise<readonly EntitlementId[]> {
    this.calls.push('restore');
    this.need();
    return [...this.account];
  }
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** The store decided something outside a purchase the game started (a payment that was pending was approved, a refund): the game is told. */
  grantLater(id: EntitlementId): void {
    this.account.add(id);
    for (const l of [...this.listeners]) l();
  }
  refund(id: EntitlementId): void {
    this.account.delete(id);
    for (const l of [...this.listeners]) l();
  }
  get listening(): number {
    return this.listeners.size;
  }

  private need(): void {
    if (!this.online) throw new Error('the store cannot be reached');
  }
}
