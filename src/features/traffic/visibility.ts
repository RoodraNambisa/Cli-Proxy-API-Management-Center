export type TrafficVisibility = { apiKeyTraffic: boolean; credentialTraffic: boolean };

export function supportsCredentialUsageCost(raw?: Record<string, unknown>) {
  return raw?.['credential-usage-cost-supported'] === true;
}

export function readCredentialUsageCost(preferences: unknown) {
  return (
    preferences !== null &&
    typeof preferences === 'object' &&
    'credential-usage-cost' in preferences &&
    preferences['credential-usage-cost'] === true
  );
}

export function readTrafficVisibility(raw: unknown): TrafficVisibility {
  const value = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  return {
    apiKeyTraffic: value['api-key-traffic'] !== false,
    credentialTraffic: value['credential-traffic'] !== false,
  };
}
