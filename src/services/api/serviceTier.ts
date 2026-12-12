import { apiClient, type ApiClientConnectionSnapshot } from './client';
import { tierPolicies, type TierPolicy } from '@/utils/serviceTierPolicy';

export const previewChoices = ['priority', 'default', 'ultrafast', 'flex', 'auto'] as const;
export type ClientTier = (typeof previewChoices)[number];
const sources = ['model', 'credential', 'channel-model', 'channel', 'priority', 'global'] as const;
type Source = (typeof sources)[number];
export type TierTarget = { name: string; config_id?: never } | { config_id: string; name?: never };
type TierPreviewInput = TierTarget & {
  model: string;
  requested_model?: string;
  service_tier?: ClientTier;
};
type Layer = { source: Source; policy: TierPolicy; selected: boolean };
export type ServiceTierResult = {
  priority: number;
  policy: TierPolicy;
  source: Source | 'inherit';
  layers: Layer[];
} & (
  | {
      outbound_status: 'set';
      outbound_tier: ClientTier;
      reason: 'forced' | 'client' | 'default-fast';
    }
  | { outbound_status: 'omit'; reason: 'client-omitted' | 'client-filtered' }
  | { outbound_status: 'unknown'; reason: 'legacy-payload' | 'requested-model-required' }
);

function isResult(data: ServiceTierResult) {
  if (
    !data ||
    !Number.isInteger(data.priority) ||
    !tierPolicies.includes(data.policy) ||
    !Array.isArray(data.layers) ||
    data.layers.length === 0 ||
    data.layers.length > sources.length ||
    data.layers.some(
      (layer) =>
        !layer ||
        !sources.includes(layer.source) ||
        !tierPolicies.includes(layer.policy) ||
        typeof layer.selected !== 'boolean'
    )
  )
    return false;
  const selected = data.layers.filter((l) => l.selected);
  if (
    data.source === 'inherit'
      ? selected.length || data.policy !== 'inherit'
      : selected.length !== 1 ||
        selected[0].source !== data.source ||
        selected[0].policy !== data.policy
  )
    return false;
  switch (data.outbound_status) {
    case 'set':
      return (
        previewChoices.includes(data.outbound_tier) &&
        ['forced', 'client', 'default-fast'].includes(data.reason)
      );
    case 'omit':
      return ['client-omitted', 'client-filtered'].includes(data.reason);
    case 'unknown':
      return ['legacy-payload', 'requested-model-required'].includes(data.reason);
    default:
      return false;
  }
}

export async function previewServiceTier(
  connection: ApiClientConnectionSnapshot,
  input: TierPreviewInput,
  signal: AbortSignal
) {
  // Keep the request independent of the editable credential and its secrets.
  const target = input.config_id ? { config_id: input.config_id } : { name: input.name };
  const data = await apiClient.postAtConnection<ServiceTierResult>(
    connection,
    '/routing/service-tier-preview',
    {
      ...target,
      model: input.model,
      ...(input.requested_model && { requested_model: input.requested_model }),
      ...(input.service_tier && { service_tier: input.service_tier }),
    },
    { signal }
  );
  if (!isResult(data)) throw new Error('Invalid service tier preview');
  return data;
}
