import { projectMediaSupport } from '@/domain/config/projectMedia';
import { projectMediaFields } from '@/types/projectMedia';
import { storageDefaultsFor } from '@/domain/config/observabilityDefaults';
import { useShallow } from 'zustand/react/shallow';
import { captureFields, supportsRequestCapture } from '@/domain/config/requestCapture';
import { supportsUsageMemoryRetention, usageMemoryFields } from '@/domain/config/usageMemory';
import { supportsCredentialUsageCost } from '@/domain/traffic/visibility';
import { useConfigStore } from '@/stores/useConfigStore';
import { invalidReplacement } from '@/utils/payloadReplace';
import { useCallback, useMemo, useReducer } from 'react';
import type { PayloadParamValueType, VisualConfigValues } from '@/types/visualConfig';
import { getCodexCustomModelValidationErrors } from '@/features/config/document/modelCatalog';
import { getVisualConfigValidationErrors } from '@/features/config/document/validation';
import { hasPayloadParamValidationErrors } from '@/features/config/document/payload';
import {
  createInitialVisualConfigState,
  visualConfigReducer,
} from '@/features/config/document/state';
import { readVisualDraft } from '@/features/config/document/read';
import { writeVisualDocument } from '@/features/config/document/write';

export function useVisualConfig() {
  const policy = useConfigStore(
    useShallow(({ config }) => config?.raw && storageDefaultsFor(config.raw))
  );
  const [draft, dispatch] = useReducer(visualConfigReducer, policy, createInitialVisualConfigState);
  const mediaSupported = useConfigStore(
    (s) => s.config?.raw?.['media-settings-supported'] === true
  );
  const rawConfig = useConfigStore((s) => s.config?.raw);
  const project = useMemo(() => projectMediaSupport(rawConfig), [rawConfig]);
  const modesSupported = useConfigStore((s) => s.config?.raw?.['webrtc-modes-supported'] === true);
  // Apply the same capability checks to preview, validation and save.
  // Keep other edits (including ICE credentials) intact on an older server.
  const state = useMemo(() => {
    const { dirtyFields, baselineValues, visualValues } = draft;
    const overrides: Partial<VisualConfigValues> = {};
    if (
      !mediaSupported &&
      ['routingCooldownStatusCode', 'multimediaCodexVideo', 'multimediaLiveSessions'].some(
        (field) => dirtyFields.has(field)
      )
    ) {
      overrides.routingCooldownStatusCode = baselineValues.routingCooldownStatusCode;
      overrides.multimediaCodexVideo = baselineValues.multimediaCodexVideo;
      overrides.multimediaLiveSessions = baselineValues.multimediaLiveSessions;
    }
    for (const [field, key] of projectMediaFields) {
      if (dirtyFields.has(field) && !project.supported.has(key))
        overrides[field] = baselineValues[field];
    }
    if (dirtyFields.has('codexLiveMediaRelay') && (!mediaSupported || !modesSupported)) {
      const media = { ...visualValues.codexLiveMediaRelay };
      if (!mediaSupported) media.maxVideoKbps = baselineValues.codexLiveMediaRelay.maxVideoKbps;
      if (!modesSupported) media.mode = baselineValues.codexLiveMediaRelay.mode;
      overrides.codexLiveMediaRelay = media;
    }
    return Object.keys(overrides).length
      ? visualConfigReducer(draft, { type: 'set_values', values: overrides })
      : draft;
  }, [draft, mediaSupported, modesSupported, project]);
  const { visualValues, baselineValues, visualParseError, storageDefaults } = state;
  // A cleared cache is not evidence of an older server. Retain this session's last policy.
  if (policy && policy !== storageDefaults) {
    dispatch({ type: 'storage_defaults', defaults: policy });
  }
  const memorySupported = useConfigStore((s) => supportsUsageMemoryRetention(s.config?.raw));
  const { logManagementV2Supported } = storageDefaults;
  const captureSupported = useConfigStore((s) => supportsRequestCapture(s.config?.raw));
  const baseDirtyFields = useMemo(() => {
    if (memorySupported && logManagementV2Supported && captureSupported) return state.dirtyFields;
    const fields = new Set(state.dirtyFields);
    if (!captureSupported) {
      for (const field of captureFields) fields.delete(field);
    }
    if (!memorySupported) {
      for (const { field } of usageMemoryFields) fields.delete(field);
    }
    if (!logManagementV2Supported) {
      fields.delete('requestErrorLog');
      fields.delete('requestLogRetentionMaxTotalSizeMb');
      fields.delete('requestLogRetentionDays');
    }
    return fields;
  }, [state.dirtyFields, memorySupported, logManagementV2Supported, captureSupported]);
  const costSupported = useConfigStore((s) => supportsCredentialUsageCost(s.config?.raw));
  const dirtyFields = useMemo(() => {
    if (costSupported || !baseDirtyFields.has('credentialUsageCost')) return baseDirtyFields;
    const fields = new Set(baseDirtyFields);
    fields.delete('credentialUsageCost');
    return fields;
  }, [baseDirtyFields, costSupported]);
  const visualDirty = dirtyFields.size > 0;
  const visualDirtyFields = useMemo(() => Array.from(dirtyFields), [dirtyFields]);
  const visualValidationErrors = useMemo(() => {
    const errors = getVisualConfigValidationErrors(visualValues, baselineValues);
    if (!captureSupported) {
      for (const field of captureFields) delete errors[field];
    }
    if (!memorySupported) {
      for (const { field } of usageMemoryFields) delete errors[field];
    }
    if (!logManagementV2Supported) {
      delete errors.requestLogRetentionMaxTotalSizeMb;
      delete errors.requestLogRetentionDays;
    }
    return errors;
  }, [visualValues, baselineValues, memorySupported, logManagementV2Supported, captureSupported]);
  const visualCodexCustomModelValidationErrors = useMemo(
    () => getCodexCustomModelValidationErrors(visualValues.codexCustomModels),
    [visualValues.codexCustomModels]
  );
  const visualHasCodexCustomModelValidationErrors = useMemo(
    () =>
      Object.values(visualCodexCustomModelValidationErrors).some((entry) =>
        Boolean(entry.id || entry.groups)
      ),
    [visualCodexCustomModelValidationErrors]
  );
  const visualHasPayloadValidationErrors = useMemo(
    () =>
      visualValues.payloadReplaceRules.some(invalidReplacement) ||
      hasPayloadParamValidationErrors(visualValues.payloadDefaultRules) ||
      hasPayloadParamValidationErrors(visualValues.payloadDefaultRawRules) ||
      hasPayloadParamValidationErrors(visualValues.payloadOverrideRules) ||
      hasPayloadParamValidationErrors(visualValues.payloadOverrideRawRules),
    [
      visualValues.payloadReplaceRules,
      visualValues.payloadDefaultRules,
      visualValues.payloadDefaultRawRules,
      visualValues.payloadOverrideRules,
      visualValues.payloadOverrideRawRules,
    ]
  );

  const loadVisualValuesFromYaml = useCallback((yamlContent: string) => {
    try {
      dispatch({ type: 'load_success', ...readVisualDraft(yamlContent) });
      return { ok: true as const };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Invalid YAML';
      dispatch({ type: 'load_error', error: message });
      return { ok: false as const, error: message };
    }
  }, []);

  const clearVisualParseError = useCallback(() => {
    dispatch({ type: 'clear_error' });
  }, []);

  const applyVisualChangesToYaml = useCallback(
    (currentYaml: string, options?: { strict: boolean }): string => {
      try {
        return writeVisualDocument(
          currentYaml,
          visualValues,
          baselineValues,
          dirtyFields,
          state.apiKeyOrigins
        );
      } catch (error) {
        // A failed preview preserves the original document and dirty state.
        // Interactive edits must surface the error before changing tabs or saving.
        if (options?.strict) throw error;
        return currentYaml;
      }
    },
    [dirtyFields, state.apiKeyOrigins, baselineValues, visualValues]
  );

  const setVisualValues = useCallback((newValues: Partial<VisualConfigValues>) => {
    dispatch({ type: 'set_values', values: newValues });
  }, []);

  return {
    storageDefaults,
    visualValues,
    baselineValues,
    visualDirty,
    visualDirtyFields,
    visualParseError,
    visualValidationErrors,
    visualCodexCustomModelValidationErrors,
    visualHasCodexCustomModelValidationErrors,
    visualHasPayloadValidationErrors,
    loadVisualValuesFromYaml,
    clearVisualParseError,
    applyVisualChangesToYaml,
    setVisualValues,
  };
}

export const VISUAL_CONFIG_PROTOCOL_OPTIONS = [
  {
    value: '',
    labelKey: 'config_management.visual.payload_rules.provider_default',
    defaultLabel: 'Default',
  },
  {
    value: 'openai',
    labelKey: 'config_management.visual.payload_rules.provider_openai',
    defaultLabel: 'OpenAI',
  },
  {
    value: 'openai-response',
    labelKey: 'config_management.visual.payload_rules.provider_openai_response',
    defaultLabel: 'OpenAI Response',
  },
  {
    value: 'gemini',
    labelKey: 'config_management.visual.payload_rules.provider_gemini',
    defaultLabel: 'Gemini',
  },
  {
    value: 'claude',
    labelKey: 'config_management.visual.payload_rules.provider_claude',
    defaultLabel: 'Claude',
  },
  {
    value: 'codex',
    labelKey: 'config_management.visual.payload_rules.provider_codex',
    defaultLabel: 'Codex',
  },
  {
    value: 'antigravity',
    labelKey: 'config_management.visual.payload_rules.provider_antigravity',
    defaultLabel: 'Antigravity',
  },
] as const;

export const VISUAL_CONFIG_PAYLOAD_VALUE_TYPE_OPTIONS = [
  {
    value: 'string',
    labelKey: 'config_management.visual.payload_rules.value_type_string',
    defaultLabel: 'String',
  },
  {
    value: 'number',
    labelKey: 'config_management.visual.payload_rules.value_type_number',
    defaultLabel: 'Number',
  },
  {
    value: 'boolean',
    labelKey: 'config_management.visual.payload_rules.value_type_boolean',
    defaultLabel: 'Boolean',
  },
  {
    value: 'json',
    labelKey: 'config_management.visual.payload_rules.value_type_json',
    defaultLabel: 'JSON',
  },
] as const satisfies ReadonlyArray<{
  value: PayloadParamValueType;
  labelKey: string;
  defaultLabel: string;
}>;

export { getPayloadParamValidationError } from '@/features/config/document/payload';
export { getCodexCustomModelValidationErrors } from '@/features/config/document/modelCatalog';
export { getVisualConfigValidationErrors } from '@/features/config/document/validation';
