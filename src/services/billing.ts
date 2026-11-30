/**
 * Google Play Billing Service
 * Integration with cordova-plugin-purchase (compatible with Capacitor applications)
 * Activation is always verified by our server against the Google Play Developer API.
 */

import { Capacitor } from '@capacitor/core';

export interface DigitalProduct {
  id: string;
  name: string;
  description: string;
  price: string;
  currency: 'JOD' | 'ILS' | 'USD';
  amount: number;
  type: 'subscription' | 'consumable';
}

/**
 * Google Play subscription SKU (must match Play Console exactly).
 * The billed amount is set in Play Console and mirrored below for UI fallbacks only —
 * do not rename the SKU or existing subscribers break.
 * Note: the Console id uses the historical spelling "supscription" (not "subscription").
 */
export const PLAY_PREMIUM_PRODUCT_ID = 'mostawdaee_supscription_169';
/** Base plan id in Play Console (annual). Plugin offer id = `${productId}@${basePlanId}`. */
export const PLAY_PREMIUM_BASE_PLAN_ID = 'annual-196';
/** cordova-plugin-purchase offer id for the annual base plan (no promotional offer_id). */
export const PLAY_PREMIUM_OFFER_ID = `${PLAY_PREMIUM_PRODUCT_ID}@${PLAY_PREMIUM_BASE_PLAN_ID}`;
/** Max wait to open the Google Play purchase sheet after the merchant taps buy. */
export const PLAY_SHEET_OPEN_TIMEOUT_MS = 15_000;
/** Minimum time reserved for offer.order() after the product offer is ready. */
const PLAY_ORDER_RESERVE_MS = 7_000;
/** Display fallback when Play has not returned a localized price yet. Must match Play Console base price. */
export const PLAY_PREMIUM_FALLBACK_PRICE = '$169';
export const PLAY_PREMIUM_AMOUNT_USD = 169;

// Configured products as declared in Google Play Console
export const PLAY_STORE_PRODUCTS: DigitalProduct[] = [
  {
    id: PLAY_PREMIUM_PRODUCT_ID,
    name: 'Mostawdaee Premium (Annual)',
    description: '1-Year Unified premium commercial access, manual device and Google Drive backup, and mobile dashboard access.',
    price: '$169.00',
    currency: 'USD',
    amount: PLAY_PREMIUM_AMOUNT_USD,
    type: 'subscription'
  }
];

export interface ProcessedTransaction {
  productId: string;
  transactionId: string;
  purchaseToken: string;
  currency: 'JOD' | 'ILS' | 'USD';
  amount: number;
  type: 'subscription' | 'consumable';
  date: number;
}

type PurchaseHandler = (tx: ProcessedTransaction) => void | Promise<void>;
let currentHandlers: { onPurchaseSuccess: PurchaseHandler; onError: (message: string) => void } | null = null;
/** Shared boot so renew never races ahead of Play product loading. */
let bootPromise: Promise<void> | null = null;
/** True while the merchant explicitly started buy/restore — transient Play retries stay quiet otherwise. */
let userBillingIntent = false;
/** Last Play billing fault (for clearer makePurchase timeouts). */
let lastPlayFault: string | null = null;
let listenersAttached = false;

/** Marks an intentional purchase/restore so Play errors surface to the UI. */
export function setBillingUserIntent(active: boolean): void {
  userBillingIntent = active;
}

/** True inside the Capacitor/Cordova Android shell (not the browser PWA). */
export function isMobileDevice(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (Capacitor.isNativePlatform()) return true;
  } catch { /* Capacitor unavailable */ }
  return !!(window as any).cordova;
}

function rawBillingText(error: unknown): string {
  if (error == null) return '';
  if (typeof error === 'string') return error;
  const e = error as { message?: string; code?: string | number; text?: string };
  return [e.message, e.text, e.code != null ? String(e.code) : ''].filter(Boolean).join(' ');
}

/** Soft product-query retries from cordova-plugin-purchase — not actionable toasts. */
export function isTransientPlayBillingError(error: unknown): boolean {
  const text = rawBillingText(error);
  if (/retrying later/i.test(text)) return true;
  if (/Loading product info failed/i.test(text) && /BILLING_UNAVAILABLE/i.test(text)) return true;
  return false;
}

/**
 * Turns raw Play / plugin faults into a short merchant-facing message.
 * Does not invent a successful purchase path — BILLING_UNAVAILABLE stays a device/Play setup issue.
 */
export function explainPlayBillingError(error: unknown, isRtl = true): string {
  const text = rawBillingText(error);
  const upper = text.toUpperCase();

  if (/USER_CANCELED|USER_CANCELLED|BILLING_RESPONSE_RESULT_USER_CANCELED/.test(upper) || /user cancelled|user canceled/i.test(text)) {
    return isRtl ? 'ألغيت عملية الدفع.' : 'The payment was cancelled.';
  }
  if (/BILLING_UNAVAILABLE|BILLING_RESPONSE_RESULT_BILLING_UNAVAILABLE/.test(upper)) {
    return isRtl
      ? 'فوترة Google Play غير متاحة على هذا الجهاز. ثبّت مستودعي من متجر Play (وليس ملفاً خارجياً)، وتأكد أن خدمات Google Play تعمل وأن حساب Google جاهز للدفع، ثم أعد المحاولة.'
      : 'Google Play Billing is unavailable on this device. Install Mostawdaee from the Play Store (not a sideloaded APK), ensure Google Play services work and the Google account can pay, then try again.';
  }
  if (/ITEM_UNAVAILABLE|PRODUCT_NOT_AVAILABLE|SKU_NOT_FOUND|BILLING_RESPONSE_RESULT_ITEM_UNAVAILABLE/.test(upper)) {
    return isRtl
      ? `منتج الاشتراك (${PLAY_PREMIUM_PRODUCT_ID}) غير متاح لهذا الحساب أو غير منشور في Play Console لهذه الحزمة.`
      : `Subscription product (${PLAY_PREMIUM_PRODUCT_ID}) is unavailable for this account or is not published in Play Console for this package.`;
  }
  if (/SERVICE_UNAVAILABLE|SERVICE_DISCONNECTED|SERVICE_TIMEOUT|NETWORK|TIMEOUT|UNAVAILABLE/i.test(upper) && /BILLING|PLAY|PURCHASE/i.test(upper)) {
    return isRtl
      ? 'تعذّر الاتصال بخدمات Google Play. تحقق من الإنترنت وأعد المحاولة بعد لحظات.'
      : 'Could not reach Google Play services. Check the connection and try again in a moment.';
  }
  if (/ITEM_ALREADY_OWNED|ALREADY_OWNED/.test(upper)) {
    return isRtl
      ? 'هذا الاشتراك مفعّل على حساب Google لهذا الجهاز. استخدم «استعادة المشتريات» لربطه بحساب مستودعي.'
      : 'This subscription is already owned on this Google account. Use Restore purchases to link it to Mostawdaee.';
  }
  if (/DEVELOPER_ERROR|BILLING_RESPONSE_RESULT_DEVELOPER_ERROR/.test(upper)) {
    return isRtl
      ? 'إعداد الفوترة في التطبيق أو Play Console غير مكتمل (توقيع/حزمة/معرف المنتج).'
      : 'Billing setup in the app or Play Console is incomplete (signing, package, or product id).';
  }

  const trimmed = text.trim();
  if (!trimmed) {
    return isRtl ? 'حدث خطأ في نظام فوترة Google Play.' : 'A Google Play Billing error occurred.';
  }
  // Keep plugin detail but strip noisy "retrying later" tails for the toast.
  return trimmed.replace(/\s*[—\-–]?\s*retrying later\.?/i, '').trim() || trimmed;
}

function productNotReadyMessage(productId: string, isRtl = true): string {
  const fault = lastPlayFault ? ` ${lastPlayFault}` : '';
  if (isRtl) {
    return (
      `تعذّر تحميل منتج الاشتراك (${productId}) من Google Play.${fault} `
      + 'ثبّت التطبيق من متجر Play (وليس ملفاً خارجياً)، وتأكد أن الاشتراك منشور ونشط في Play Console للحزمة com.mostawdaee.app.'
    );
  }
  return (
    `Could not load subscription product (${productId}) from Google Play.${fault} `
    + 'Install the app from the Play Store (not a sideloaded file) and ensure the subscription is active in Play Console for com.mostawdaee.app.'
  );
}

function playSheetTimeoutMessage(isRtl: boolean): string {
  return isRtl
    ? 'تعذر الاتصال بـ Google Play، يرجى المحاولة لاحقاً.'
    : 'Could not connect to Google Play. Please try again later.';
}

function withTimeout<T>(promise: Promise<T>, ms: number, timeoutMessage: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(timeoutMessage));
    }, ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function waitForStoreReady(store: any, timeoutMs = 12_000): Promise<void> {
  if (store.isReady) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('انتهت مهلة تهيئة Google Play. تحقق من الاتصال وأعد المحاولة.'));
    }, timeoutMs);
    store.ready(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/** Prefer the annual base-plan offer; fall back to the first loaded offer. */
function resolveSubscriptionOffer(productObj: any, productId: string, basePlanId: string): any | null {
  if (!productObj) return null;
  const explicitId = `${productId}@${basePlanId}`;
  const byExplicit = typeof productObj.getOffer === 'function' ? productObj.getOffer(explicitId) : null;
  if (byExplicit) return byExplicit;

  const offers: any[] = Array.isArray(productObj.offers) ? productObj.offers : [];
  const byBase = offers.find((o) => {
    const id = String(o?.id || '');
    return id === explicitId || id.endsWith(`@${basePlanId}`) || id.includes(`@${basePlanId}@`);
  });
  if (byBase) return byBase;

  if (typeof productObj.getOffer === 'function') {
    const first = productObj.getOffer();
    if (first) return first;
  }
  return offers[0] || null;
}

async function waitForOffer(
  store: any,
  Platform: any,
  productId: string,
  basePlanId: string,
  timeoutMs: number,
  isRtl: boolean,
): Promise<any> {
  const deadline = Date.now() + timeoutMs;
  let attempt = 0;
  while (Date.now() < deadline) {
    attempt += 1;
    const productObj = store.get(productId, Platform.GOOGLE_PLAY);
    const offerIds = (productObj?.offers || []).map((o: any) => o?.id).filter(Boolean);
    console.log('[PlayBilling] stage: poll-offer', {
      attempt,
      productId,
      basePlanId,
      wantOfferId: `${productId}@${basePlanId}`,
      productFound: !!productObj,
      offerIds,
    });
    const offer = resolveSubscriptionOffer(productObj, productId, basePlanId);
    if (productObj && offer) {
      console.log('[PlayBilling] stage: offer-ready', { offerId: offer.id, productId: offer.productId });
      return offer;
    }
    await new Promise((r) => setTimeout(r, 250));
    try { await store.update?.(); } catch { /* ignore transient update errors while waiting */ }
  }
  throw new Error(productNotReadyMessage(productId, isRtl));
}

function attachStoreListeners(store: any, ProductType: any, Platform: any): void {
  if (listenersAttached) return;
  listenersAttached = true;

  store.register(PLAY_STORE_PRODUCTS.map((p) => ({
    id: p.id,
    type: p.type === 'subscription' ? ProductType.PAID_SUBSCRIPTION : ProductType.CONSUMABLE,
    platform: Platform.GOOGLE_PLAY,
  })));

  store.when()
    .approved(async (transaction: any) => {
      console.log('[PlayBilling] stage: approved');

      const productId = transaction.products?.[0]?.id || transaction.productId;
      const matchingProduct = PLAY_STORE_PRODUCTS.find((p) => p.id === productId);
      if (!matchingProduct) {
        console.warn(`[PlayBilling] stage: approved-unknown-product`, productId);
        return;
      }

      const purchaseToken: string =
        transaction.nativePurchase?.purchaseToken ||
        transaction.purchaseToken ||
        transaction.token ||
        '';
      if (!purchaseToken) {
        console.error('[PlayBilling] stage: approved-missing-token');
        currentHandlers?.onError(explainPlayBillingError('Google Play لم يُرجع رمز الشراء', true));
        return;
      }

      const onSuccess = currentHandlers?.onPurchaseSuccess;
      if (!onSuccess) {
        // Never finish/ack without a handler: that would drop the purchase before server activation.
        console.warn('[PlayBilling] stage: approved-no-handler — leaving pending for retry');
        return;
      }

      const processedTx: ProcessedTransaction = {
        productId,
        transactionId: transaction.transactionId || '',
        purchaseToken,
        currency: matchingProduct.currency,
        amount: matchingProduct.amount,
        type: matchingProduct.type,
        date: Date.now(),
      };

      try {
        console.log('[PlayBilling] stage: activate-server');
        await onSuccess(processedTx);
        // Acknowledge only after our server verified + granted access.
        console.log('[PlayBilling] stage: finish-transaction');
        await transaction.finish();
        console.log('[PlayBilling] stage: purchase-complete');
      } catch (err) {
        console.warn('[PlayBilling] stage: activate-failed — purchase left pending for retry', err);
      }
    });

  store.error((err: any) => {
    const explained = explainPlayBillingError(err, true);
    lastPlayFault = explained;
    console.error('[Google Play Billing] Error from official billing system:', err);
    // Soft product-query retries must not spam toasts; makePurchase timeout explains the final fault.
    if (isTransientPlayBillingError(err)) return;
    currentHandlers?.onError(explained);
  });
}

/**
 * Registers products/listeners and waits until Google Play has loaded them.
 * Safe to call repeatedly; handlers always point at the latest screen.
 */
export function initializeBilling(
  onPurchaseSuccess: PurchaseHandler,
  onError: (message: string) => void
): Promise<void> {
  currentHandlers = { onPurchaseSuccess, onError };

  if (bootPromise) return bootPromise;

  bootPromise = (async () => {
    const CdvPurchase = (window as any).CdvPurchase;
    if (!CdvPurchase) {
      if (!isMobileDevice()) {
        console.info('[Google Play Billing] Not running in the Android app; billing is unavailable.');
        return;
      }
      throw new Error(
        'مكتبة Google Play Billing غير محمّلة في هذا البناء. ثبّت مستودعي من متجر Play أو أعد تثبيت النسخة الرسمية.'
      );
    }

    const { store, ProductType, Platform } = CdvPurchase;
    if (!store) {
      throw new Error('واجهة الفوترة في التطبيق غير جاهزة.');
    }

    console.log('[Google Play Billing] Registering digital products for Google Play Billing...');
    attachStoreListeners(store, ProductType, Platform);

    const initErrors = await store.initialize([Platform.GOOGLE_PLAY]);
    if (Array.isArray(initErrors) && initErrors.length > 0) {
      const first = initErrors[0];
      throw new Error(explainPlayBillingError(first, true));
    }
    await waitForStoreReady(store);
    try { await store.update?.(); } catch { /* product query may still be warming up */ }
    console.log('[Google Play Billing] Store ready.');
  })().catch((error: any) => {
    // Allow a later renew attempt to reboot after a failed first init.
    bootPromise = null;
    const message = explainPlayBillingError(error, true);
    lastPlayFault = message;
    // Single notify — callers that await catch may also toast; prefer handler when user intent is on.
    if (userBillingIntent) currentHandlers?.onError(message);
    else console.warn('[Google Play Billing] Init failed:', message);
    throw Object.assign(error instanceof Error ? error : new Error(message), { message });
  });

  return bootPromise;
}

/** Opens Google's native payment sheet. Purchases only exist in the Android app. */
export async function makePurchase(
  productId: string = PLAY_PREMIUM_PRODUCT_ID,
  isRtl = true,
  basePlanId: string = PLAY_PREMIUM_BASE_PLAN_ID,
): Promise<boolean> {
  const startedAt = Date.now();
  const deadline = startedAt + PLAY_SHEET_OPEN_TIMEOUT_MS;
  const remaining = () => Math.max(500, deadline - Date.now());
  const timeoutMsg = playSheetTimeoutMessage(isRtl);

  console.log('[PlayBilling] stage: start', {
    productId,
    basePlanId,
    offerId: `${productId}@${basePlanId}`,
    timeoutMs: PLAY_SHEET_OPEN_TIMEOUT_MS,
  });

  const matchingProduct = PLAY_STORE_PRODUCTS.find((p) => p.id === productId);
  if (!matchingProduct) {
    console.error('[PlayBilling] stage: unknown-product', productId);
    throw new Error(isRtl ? `منتج غير معروف: ${productId}` : `Unknown product: ${productId}`);
  }

  const CdvPurchase = (window as any).CdvPurchase;
  if (!CdvPurchase?.store) {
    console.error('[PlayBilling] stage: no-store (not Android / plugin missing)');
    throw new Error(
      isRtl
        ? 'الاشتراك متاح فقط من تطبيق مستودعي على أندرويد عبر Google Play.'
        : 'Subscriptions are only available in the Mostawdaee Android app via Google Play.'
    );
  }

  setBillingUserIntent(true);
  try {
    if (!bootPromise) {
      console.error('[PlayBilling] stage: billing-not-initialized');
      throw new Error(
        isRtl
          ? 'الفوترة غير مهيأة. أعد فتح شاشة الاشتراك ثم حاول مرة أخرى.'
          : 'Billing is not ready. Reopen the subscription screen and try again.'
      );
    }

    console.log('[PlayBilling] stage: await-boot');
    await withTimeout(bootPromise, remaining(), timeoutMsg);

    const { store, Platform } = CdvPurchase;
    console.log('[PlayBilling] stage: store-update');
    try { await store.update?.(); } catch (err) {
      console.warn('[PlayBilling] stage: store-update-soft-fail', err);
    }

    // Keep enough budget for order() after the offer loads (slow product queries must not starve the sheet).
    const offerWaitMs = Math.max(500, remaining() - PLAY_ORDER_RESERVE_MS);
    console.log('[PlayBilling] stage: wait-offer', { productId, basePlanId, offerWaitMs, msLeft: remaining() });
    const offer = await waitForOffer(store, Platform, productId, basePlanId, offerWaitMs, isRtl);

    const orderWaitMs = Math.max(PLAY_ORDER_RESERVE_MS, remaining());
    console.log('[PlayBilling] stage: order-call', {
      offerId: offer?.id,
      productId: offer?.productId,
      canPurchase: offer?.canPurchase,
      orderWaitMs,
    });
    // offer.order() can hang if Play Billing never surfaces a sheet — never leave the UI spinning.
    const error = await withTimeout(
      Promise.resolve().then(() => offer.order()),
      orderWaitMs,
      timeoutMsg,
    );

    if (error) {
      console.error('[PlayBilling] stage: order-error', error);
      throw new Error(explainPlayBillingError(error, isRtl));
    }

    console.log('[PlayBilling] stage: order-accepted (Play sheet should be open)', {
      elapsedMs: Date.now() - startedAt,
    });
    return true;
  } catch (err) {
    console.error('[PlayBilling] stage: failed', {
      elapsedMs: Date.now() - startedAt,
      error: err instanceof Error ? err.message : err,
      lastPlayFault,
    });
    throw err;
  } finally {
    console.log('[PlayBilling] stage: finally (clear user intent / unlock UI path)');
    setBillingUserIntent(false);
  }
}

/** Price as Google Play formats it for this account's country (e.g. "JOD 71.000"), once the product has loaded. */
export function playLocalizedPrice(productId: string): string | null {
  const CdvPurchase = (window as any).CdvPurchase;
  if (!CdvPurchase?.store) return null;
  const product = CdvPurchase.store.get(productId, CdvPurchase.Platform.GOOGLE_PLAY);
  const price = product?.pricing?.price || product?.getOffer?.()?.pricingPhases?.[0]?.price;
  return typeof price === 'string' && price.trim() ? price : null;
}

/** Purchase tokens Google Play reports as owned on this device (after initializeBilling). */
export function ownedPurchaseTokens(): string[] {
  const store = (window as any).CdvPurchase?.store;
  if (!store) return [];
  const tokens = new Set<string>();
  for (const receipt of store.localReceipts || []) {
    for (const tx of receipt.transactions || []) {
      const ownsPremium = (tx.products || []).some((p: any) => PLAY_STORE_PRODUCTS.some((known) => known.id === p.id));
      const token = tx.nativePurchase?.purchaseToken || tx.purchaseToken;
      if (ownsPremium && token) tokens.add(token);
    }
  }
  return [...tokens];
}

/** Asks Google Play for this Google account's purchases again (reinstall, new phone). */
export async function restorePurchases(): Promise<string[]> {
  const store = (window as any).CdvPurchase?.store;
  if (!store) throw new Error('الاستعادة متاحة فقط من تطبيق أندرويد.');
  setBillingUserIntent(true);
  try {
    if (bootPromise) await bootPromise;
    const error = await store.restorePurchases();
    if (error) throw new Error(explainPlayBillingError(error, true));
    return ownedPurchaseTokens();
  } finally {
    setBillingUserIntent(false);
  }
}
