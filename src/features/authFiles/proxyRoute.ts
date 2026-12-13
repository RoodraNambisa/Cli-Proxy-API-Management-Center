import type { TFunction } from 'i18next';
import type { AuthFileProxyRoute } from '@/types/authFile';

export function credentialProxyRoute(route: AuthFileProxyRoute, t: TFunction) {
  const source = [
    'auth',
    'pool',
    'global',
    'inherit',
    'direct',
    'source_snapshot',
    'relay',
  ].includes(route.source)
    ? route.source
    : 'inherit';
  const relay = source === 'relay';
  const address = relay
    ? t('credential_proxy.relay')
    : route.mode === 'invalid'
      ? t('credential_proxy.invalid')
      : route.pending
        ? t('credential_proxy.pending')
        : route.mode === 'direct'
          ? t('credential_proxy.direct')
          : route.address || t('credential_proxy.inherit');
  return { address, relay, source };
}
