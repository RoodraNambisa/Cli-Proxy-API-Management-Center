export const TLS_TRUST_ANCHORS_KEY = 'tls-trust-anchors-enabled';

export function readTLSTrustAnchors(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value !== 'boolean')
    throw new Error('chatgpt-web.tls-trust-anchors-enabled must be a boolean');
  return value;
}
