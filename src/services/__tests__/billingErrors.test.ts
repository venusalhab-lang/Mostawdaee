import { describe, expect, it } from 'vitest';
import {
  explainPlayBillingError,
  isTransientPlayBillingError,
  PLAY_PREMIUM_BASE_PLAN_ID,
  PLAY_PREMIUM_OFFER_ID,
  PLAY_PREMIUM_PRODUCT_ID,
} from '../billing';

describe('Play billing error mapping', () => {
  it('treats product-load BILLING_UNAVAILABLE retries as transient', () => {
    const raw = 'Loading product info failed - Error. BILLING_UNAVAILABLE: Billing Unavailable - retrying later.';
    expect(isTransientPlayBillingError(raw)).toBe(true);
    expect(explainPlayBillingError(raw, true)).toMatch(/فوترة Google Play غير متاحة/);
    expect(explainPlayBillingError(raw, false)).toMatch(/Billing is unavailable/i);
  });

  it('maps user cancel and already-owned clearly', () => {
    expect(explainPlayBillingError({ code: 'USER_CANCELED', message: 'cancel' }, false)).toMatch(/cancelled/i);
    expect(explainPlayBillingError('ITEM_ALREADY_OWNED', true)).toMatch(/استعادة المشتريات/);
  });

  it('maps missing SKU separately from billing unavailable', () => {
    expect(explainPlayBillingError('ITEM_UNAVAILABLE', true)).toMatch(/غير متاح/);
  });

  it('keeps Play Console product and annual base-plan ids explicit', () => {
    expect(PLAY_PREMIUM_PRODUCT_ID).toBe('mostawdaee_supscription_169');
    expect(PLAY_PREMIUM_BASE_PLAN_ID).toBe('annual-196');
    expect(PLAY_PREMIUM_OFFER_ID).toBe('mostawdaee_supscription_169@annual-196');
  });
});
