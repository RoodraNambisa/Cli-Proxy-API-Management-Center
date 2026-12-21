import type { CredentialValues } from '@/types/providerCredential';
import type { ApiKeyEntry, ModelAlias, OpenAIProviderConfig, ProviderKeyConfig } from '@/types';
import { CODEX_IMAGE_FIELD } from '@/utils/codexImageGeneration';
import { serializeModelContextLength } from '@/utils/modelContextLength';
import { serializeModelThinking } from '@/utils/modelThinking';
import { serializeRequestScopedErrors } from '@/utils/requestScopedErrors';
import { tierDraftKey, type TierFields } from '@/utils/serviceTierPolicy';

type Provider = ProviderKeyConfig | OpenAIProviderConfig;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function tierChanges(before?: TierFields, after?: TierFields): TierFields {
  const fields: TierFields = {};
  if (tierDraftKey(before) === tierDraftKey(after)) return fields;
  if (
    after?.['service-tier-policy'] !== undefined &&
    before?.['service-tier-policy'] !== after['service-tier-policy']
  ) {
    fields['service-tier-policy'] = after['service-tier-policy'];
  }
  if (
    after?.['service-tier-models'] !== undefined &&
    !same(before?.['service-tier-models'], after['service-tier-models'])
  ) {
    fields['service-tier-models'] = after['service-tier-models'];
  }
  return fields;
}

// Only translate the edited model collection when that field actually changed.
// Retain extension fields on each model, including fields unknown to this editor.
function modelValues(models: ModelAlias[]) {
  return models.map(
    ({
      displayName,
      maxContextLength,
      isCompat,
      inputModalities,
      testModel,
      thinking,
      ...other
    }) => ({
      ...other,
      ...(displayName && { 'display-name': displayName }),
      ...(maxContextLength != null && {
        'max-context-length': serializeModelContextLength(maxContextLength),
      }),
      ...(isCompat !== undefined && { 'is-compat': isCompat }),
      ...(inputModalities?.length && { 'input-modalities': inputModalities }),
      ...(testModel && { 'test-model': testModel }),
      ...(thinking && { thinking: serializeModelThinking(thinking) }),
    })
  );
}

function commonChanges(
  before: Provider | undefined,
  after: Provider,
  modelsChanged: boolean,
  headersChanged: boolean
): CredentialValues {
  const patch: CredentialValues = tierChanges(before?.serviceTiers, after.serviceTiers);
  if ((before?.baseUrl ?? '') !== (after.baseUrl ?? '')) patch['base-url'] = after.baseUrl ?? '';
  if ((before?.prefix ?? '') !== (after.prefix ?? '')) patch.prefix = after.prefix ?? '';
  if (before?.priority !== after.priority) patch.priority = after.priority ?? 0;
  if (before?.requestRetry !== after.requestRetry)
    patch['request-retry'] = after.requestRetry ?? null;
  if (!same(before?.requestScopedErrors, after.requestScopedErrors))
    patch['request-scoped-errors'] =
      serializeRequestScopedErrors(after.requestScopedErrors) ?? null;
  if (headersChanged) patch.headers = after.headers ?? {};
  if (modelsChanged) {
    patch.models = modelValues(after.models ?? []);
    if (!patch.models.length && before?.management?.['models-mode'] === 'selected')
      patch['models-mode'] = 'default';
  }
  return patch;
}

function keyChanges(
  before: ProviderKeyConfig | undefined,
  after: ProviderKeyConfig,
  modelsChanged: boolean,
  headersChanged: boolean
) {
  const patch = commonChanges(before, after, modelsChanged, headersChanged);
  if (before?.apiKey !== after.apiKey) patch['api-key'] = after.apiKey;
  if (before?.weight !== after.weight) patch.weight = after.weight ?? null;
  if ((before?.proxyUrl ?? '') !== (after.proxyUrl ?? ''))
    patch['proxy-url'] = after.proxyUrl ?? '';
  if (!same(before?.excludedModels ?? [], after.excludedModels ?? []))
    patch['excluded-models'] = after.excludedModels ?? [];
  return { values: patch };
}

export function codexChanges(
  before: ProviderKeyConfig | undefined,
  after: ProviderKeyConfig,
  modelsChanged: boolean,
  headersChanged: boolean
) {
  const { values: patch } = keyChanges(before, after, modelsChanged, headersChanged);
  if (Boolean(before?.websockets) !== after.websockets) patch.websockets = after.websockets;
  if (Boolean(before?.alphaSearch) !== after.alphaSearch) patch['alpha-search'] = after.alphaSearch;
  if ((before?.disableImageGeneration ?? null) !== (after.disableImageGeneration ?? null))
    patch[CODEX_IMAGE_FIELD] = after.disableImageGeneration ?? null;
  if (!same(before?.proxyRegion, after.proxyRegion))
    patch['proxy-region'] = after.proxyRegion ?? null;
  return { values: patch };
}

// Treat an implicit alias as its model name so untouched rows keep future fields.
export function nativeKeyChanges(
  before: ProviderKeyConfig | undefined,
  after: ProviderKeyConfig
): DraftChanges {
  const normalized = (rows: ModelAlias[] = []) =>
    modelValues(rows).map((model) => ({ ...model, alias: model.alias || model.name }));
  const { values } = keyChanges(
    before,
    after,
    !same(normalized(before?.models), normalized(after.models)),
    !same(before?.headers ?? {}, after.headers ?? {})
  );
  if (!same(before?.cloak, after.cloak)) {
    const cloak = after.cloak;
    values.cloak = cloak
      ? {
          mode: cloak.mode,
          'strict-mode': cloak.strictMode,
          'sensitive-words': cloak.sensitiveWords,
        }
      : null;
  }
  return { values };
}

export function emptyKeyRow(entry: ApiKeyEntry) {
  return (
    !entry.credentialId &&
    !entry.apiKey.trim() &&
    !entry.proxyUrl?.trim() &&
    entry.weight === undefined &&
    !Object.keys(entry.headers ?? {}).length &&
    !entry.serviceTiers?.['service-tier-policy'] &&
    !entry.serviceTiers?.['service-tier-models']
  );
}

export type DraftChanges = {
  values: CredentialValues;
  child?: { id: string; revision: string };
};

// A single edited key has its own revision. Structural or multi-key edits stay
// in one parent patch so a rejected change never leaves a half-saved channel.
function singleKeyChange(before: ApiKeyEntry[], after: ApiKeyEntry[]): DraftChanges | undefined {
  if (before.length !== after.length) return;
  let change: DraftChanges | undefined;
  for (let i = 0; i < before.length; i++) {
    const saved = before[i];
    const next = after[i];
    if (!saved.credentialId || !saved.revision || next.credentialId !== saved.credentialId) return;
    const values: CredentialValues = tierChanges(saved.serviceTiers, next.serviceTiers);
    if (saved.apiKey !== next.apiKey) values['api-key'] = next.apiKey;
    if ((saved.proxyUrl ?? '') !== (next.proxyUrl ?? '')) values['proxy-url'] = next.proxyUrl ?? '';
    if (saved.weight !== next.weight) values.weight = next.weight ?? null;
    if (!Object.keys(values).length) continue;
    if (change) return;
    change = { values, child: { id: saved.credentialId, revision: saved.revision } };
  }
  return change;
}

export function openAIChanges(
  before: OpenAIProviderConfig | undefined,
  after: OpenAIProviderConfig,
  modelsChanged: boolean,
  headersChanged: boolean,
  entriesChanged: boolean
): DraftChanges {
  const patch = commonChanges(before, after, modelsChanged, headersChanged);
  if (before?.name !== after.name) patch.name = after.name;
  if (before?.testModel !== after.testModel) patch['test-model'] = after.testModel ?? '';
  // The management endpoint replaces the whole child array when provided.
  // Never submit it for a parent-only edit.
  if (entriesChanged) {
    if (before && !Object.keys(patch).length) {
      const child = singleKeyChange(before.apiKeyEntries, after.apiKeyEntries);
      if (child) return child;
    }
    const prior = new Map(
      before?.apiKeyEntries.filter((v) => v.credentialId).map((v) => [v.credentialId, v])
    );
    patch['api-key-entries'] = after.apiKeyEntries.map((entry) => {
      const saved = entry.credentialId ? prior.get(entry.credentialId) : undefined;
      return {
        ...entry.management,
        ...entry.serviceTiers,
        ...(entry.credentialId && { 'credential-id': entry.credentialId }),
        ...(entry.disabled !== undefined && { disabled: entry.disabled }),
        'api-key': entry.apiKey,
        ...((entry.weight !== undefined || saved?.weight !== undefined) && {
          weight: entry.weight ?? null,
        }),
        ...((entry.proxyUrl || saved?.proxyUrl) && { 'proxy-url': entry.proxyUrl ?? '' }),
        ...(entry.headers && Object.keys(entry.headers).length && { headers: entry.headers }),
      };
    });
  }
  return { values: patch };
}
