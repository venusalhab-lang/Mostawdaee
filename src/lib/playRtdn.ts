/**
 * Google Play Real-time Developer Notifications (Pub/Sub push payload helpers).
 * The server always re-reads Google for entitlement; this module only classifies
 * the push body so test / empty / actionable messages are handled safely.
 */

export type RtdnKind =
  | 'empty'
  | 'unparseable'
  | 'test'
  | 'subscription'
  | 'voided'
  | 'one_time'
  | 'unknown';

export interface RtdnParsed {
  kind: RtdnKind;
  packageName: string | null;
  purchaseToken: string | null;
  /** subscriptionNotification.notificationType when present */
  notificationType: number | null;
  /** Human label for logs */
  label: string;
}

const SUBSCRIPTION_TYPE_LABELS: Record<number, string> = {
  1: 'SUBSCRIPTION_RECOVERED',
  2: 'SUBSCRIPTION_RENEWED',
  3: 'SUBSCRIPTION_CANCELED',
  4: 'SUBSCRIPTION_PURCHASED',
  5: 'SUBSCRIPTION_ON_HOLD',
  6: 'SUBSCRIPTION_IN_GRACE_PERIOD',
  7: 'SUBSCRIPTION_RESTARTED',
  8: 'SUBSCRIPTION_PRICE_CHANGE_CONFIRMED',
  9: 'SUBSCRIPTION_DEFERRED',
  10: 'SUBSCRIPTION_PAUSED',
  11: 'SUBSCRIPTION_PAUSE_SCHEDULE_CHANGED',
  12: 'SUBSCRIPTION_REVOKED',
  13: 'SUBSCRIPTION_EXPIRED',
  20: 'SUBSCRIPTION_PENDING_PURCHASE_CANCELED',
};

/** Decode Pub/Sub `message.data` (base64) into a Play Developer Notification object. */
export function decodePubSubMessageData(data: unknown): { ok: true; json: any } | { ok: false; reason: string } {
  if (data == null || data === '') return { ok: true, json: null };
  const encoded = String(data);
  let raw: string;
  try {
    raw = Buffer.from(encoded, 'base64').toString('utf8');
  } catch {
    return { ok: false, reason: 'invalid_base64' };
  }
  if (!raw.trim()) return { ok: true, json: null };
  try {
    return { ok: true, json: JSON.parse(raw) };
  } catch {
    return { ok: false, reason: 'invalid_json' };
  }
}

export function classifyPlayDeveloperNotification(notification: any): RtdnParsed {
  if (notification == null || typeof notification !== 'object') {
    return {
      kind: 'empty',
      packageName: null,
      purchaseToken: null,
      notificationType: null,
      label: 'empty',
    };
  }

  const packageName = typeof notification.packageName === 'string' ? notification.packageName : null;

  if (notification.testNotification) {
    return {
      kind: 'test',
      packageName,
      purchaseToken: null,
      notificationType: null,
      label: 'testNotification',
    };
  }

  const sub = notification.subscriptionNotification;
  if (sub && typeof sub === 'object') {
    const notificationType = Number.isFinite(Number(sub.notificationType)) ? Number(sub.notificationType) : null;
    const purchaseToken = typeof sub.purchaseToken === 'string' && sub.purchaseToken.trim()
      ? sub.purchaseToken.trim()
      : null;
    const typeLabel = notificationType != null
      ? (SUBSCRIPTION_TYPE_LABELS[notificationType] || `TYPE_${notificationType}`)
      : 'SUBSCRIPTION';
    return {
      kind: 'subscription',
      packageName,
      purchaseToken,
      notificationType,
      label: typeLabel,
    };
  }

  const voided = notification.voidedPurchaseNotification;
  if (voided && typeof voided === 'object') {
    const purchaseToken = typeof voided.purchaseToken === 'string' && voided.purchaseToken.trim()
      ? voided.purchaseToken.trim()
      : null;
    return {
      kind: 'voided',
      packageName,
      purchaseToken,
      notificationType: null,
      label: 'voidedPurchaseNotification',
    };
  }

  if (notification.oneTimeProductNotification) {
    return {
      kind: 'one_time',
      packageName,
      purchaseToken: null,
      notificationType: null,
      label: 'oneTimeProductNotification',
    };
  }

  return {
    kind: 'unknown',
    packageName,
    purchaseToken: null,
    notificationType: null,
    label: 'unknown',
  };
}

/**
 * True when the push should be acknowledged with 204 and no Play API / DB work.
 * Test pings, empty bodies, one-time products, and malformed payloads are no-ops for subscriptions.
 */
export function isRtdnNoOp(parsed: RtdnParsed): boolean {
  if (parsed.kind === 'test' || parsed.kind === 'empty' || parsed.kind === 'unparseable') return true;
  if (parsed.kind === 'one_time' || parsed.kind === 'unknown') return true;
  if ((parsed.kind === 'subscription' || parsed.kind === 'voided') && !parsed.purchaseToken) return true;
  return false;
}
