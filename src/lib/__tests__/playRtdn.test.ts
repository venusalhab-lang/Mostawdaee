import { describe, expect, it } from 'vitest';
import {
  classifyPlayDeveloperNotification,
  decodePubSubMessageData,
  isRtdnNoOp,
} from '../playRtdn';

describe('playRtdn', () => {
  it('acks Play Console test notifications without a purchase token', () => {
    const parsed = classifyPlayDeveloperNotification({
      version: '1.0',
      packageName: 'com.mostawdaee.app',
      eventTimeMillis: '1700000000000',
      testNotification: { version: '1.0' },
    });
    expect(parsed.kind).toBe('test');
    expect(parsed.purchaseToken).toBeNull();
    expect(isRtdnNoOp(parsed)).toBe(true);
  });

  it('classifies subscription purchase / renew / cancel types', () => {
    const purchased = classifyPlayDeveloperNotification({
      packageName: 'com.mostawdaee.app',
      subscriptionNotification: {
        version: '1.0',
        notificationType: 4,
        purchaseToken: 'tok_purchase',
        subscriptionId: 'mostawdaee_supscription_169',
      },
    });
    expect(purchased).toMatchObject({
      kind: 'subscription',
      label: 'SUBSCRIPTION_PURCHASED',
      purchaseToken: 'tok_purchase',
      notificationType: 4,
    });
    expect(isRtdnNoOp(purchased)).toBe(false);

    const renewed = classifyPlayDeveloperNotification({
      subscriptionNotification: { notificationType: 2, purchaseToken: 'tok_renew' },
    });
    expect(renewed.label).toBe('SUBSCRIPTION_RENEWED');

    const canceled = classifyPlayDeveloperNotification({
      subscriptionNotification: { notificationType: 3, purchaseToken: 'tok_cancel' },
    });
    expect(canceled.label).toBe('SUBSCRIPTION_CANCELED');
  });

  it('classifies voided purchases and ignores one-time products', () => {
    const voided = classifyPlayDeveloperNotification({
      voidedPurchaseNotification: { purchaseToken: 'tok_void', productType: 1 },
    });
    expect(voided.kind).toBe('voided');
    expect(isRtdnNoOp(voided)).toBe(false);

    const oneTime = classifyPlayDeveloperNotification({
      oneTimeProductNotification: { notificationType: 1, purchaseToken: 'tok_iap' },
    });
    expect(oneTime.kind).toBe('one_time');
    expect(isRtdnNoOp(oneTime)).toBe(true);
  });

  it('decodes Pub/Sub base64 data and treats bad payloads as unparseable', () => {
    const payload = Buffer.from(JSON.stringify({ testNotification: { version: '1.0' } }), 'utf8').toString('base64');
    const ok = decodePubSubMessageData(payload);
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(classifyPlayDeveloperNotification(ok.json).kind).toBe('test');
    }

    const bad = decodePubSubMessageData(Buffer.from('{not-json', 'utf8').toString('base64'));
    expect(bad.ok).toBe(false);

    expect(decodePubSubMessageData('').ok).toBe(true);
    expect(decodePubSubMessageData(null).ok).toBe(true);
  });

  it('treats subscription notices without a token as no-ops', () => {
    const parsed = classifyPlayDeveloperNotification({
      subscriptionNotification: { notificationType: 4 },
    });
    expect(parsed.kind).toBe('subscription');
    expect(isRtdnNoOp(parsed)).toBe(true);
  });
});
