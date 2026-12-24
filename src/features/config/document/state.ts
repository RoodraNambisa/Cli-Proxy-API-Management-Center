import {
  legacyStorage,
  resolveStorage,
  storageFields,
  type StorageFields,
  type StorageDefaults,
  type StorageSource,
} from '@/domain/config/observabilityDefaults';
import type { VisualDocumentValues, VisualDraft } from './read';
import type { VisualConfigValues } from '@/types/visualConfig';
import { DEFAULT_VISUAL_VALUES } from '@/configuration/visualDefaults';
import { deepClone } from '@/features/config/document/yaml';
import { apiKeyRowOrigins, splitApiKeysText } from './apiKeys';
import { getNextDirtyFields } from '@/features/config/document/dirty';

type VisualConfigState = {
  visualValues: VisualDocumentValues;
  baselineValues: VisualDocumentValues;
  storage: StorageSource;
  storageDefaults: StorageDefaults;
  dirtyFields: Set<string>;
  apiKeyOrigins?: readonly number[];
  visualParseError: string | null;
};

type VisualConfigAction =
  | ({ type: 'load_success' } & VisualDraft)
  | { type: 'storage_defaults'; defaults: StorageDefaults }
  | { type: 'clear_error' }
  | {
      type: 'load_error';
      error: string;
    }
  | {
      type: 'set_values';
      values: Partial<VisualConfigValues>;
    };

export function createInitialVisualConfigState(
  // Until /config identifies a legacy server, avoid activating unrelated camelCase keys.
  defaults: StorageDefaults = { ...legacyStorage, canonicalKeysOnly: true }
): VisualConfigState {
  const initialValues = deepClone({
    ...DEFAULT_VISUAL_VALUES,
    ...storageFields(defaults),
    storageDefaults: defaults,
  });
  return {
    storage: { explicit: {}, legacy: {} },
    storageDefaults: defaults,
    visualValues: initialValues,
    baselineValues: deepClone(initialValues),
    dirtyFields: new Set(),
    visualParseError: null,
  };
}

function mergeVisualConfigValues(
  currentValues: VisualConfigValues,
  patch: Partial<VisualConfigValues>
): VisualConfigValues {
  const nextValues: VisualConfigValues = { ...currentValues, ...patch } as VisualConfigValues;
  if (patch.authMaintenance) {
    nextValues.authMaintenance = { ...currentValues.authMaintenance, ...patch.authMaintenance };
  }
  if (patch.images) {
    nextValues.images = { ...currentValues.images, ...patch.images };
    if (patch.images.native) {
      nextValues.images.native = {
        ...currentValues.images.native,
        ...patch.images.native,
        generations: patch.images.native.generations
          ? { ...currentValues.images.native.generations, ...patch.images.native.generations }
          : currentValues.images.native.generations,
        edits: patch.images.native.edits
          ? { ...currentValues.images.native.edits, ...patch.images.native.edits }
          : currentValues.images.native.edits,
      };
    }
  }
  if (patch.streaming) {
    nextValues.streaming = { ...currentValues.streaming, ...patch.streaming };
  }
  if (patch.disabledImageGenerationToolError) {
    nextValues.disabledImageGenerationToolError = {
      ...currentValues.disabledImageGenerationToolError,
      ...patch.disabledImageGenerationToolError,
    };
  }
  return nextValues;
}

export function visualConfigReducer(
  state: VisualConfigState,
  action: VisualConfigAction
): VisualConfigState {
  switch (action.type) {
    case 'load_success': {
      const values = {
        ...action.values,
        ...resolveStorage(action.storage, state.storageDefaults),
        storageDefaults: state.storageDefaults,
      };
      return {
        storage: action.storage,
        storageDefaults: state.storageDefaults,
        visualValues: values,
        baselineValues: deepClone(values),
        dirtyFields: new Set(),
        visualParseError: null,
      };
    }
    case 'storage_defaults': {
      const storageDefaults = action.defaults;
      const fields: Partial<StorageFields> = resolveStorage(state.storage, storageDefaults);
      for (const key of Object.keys(state.storage.explicit) as (keyof StorageFields)[]) {
        delete fields[key];
      }
      const baselineValues = { ...state.baselineValues, ...fields, storageDefaults };
      const clean = { ...fields };
      for (const field of Object.keys(clean) as (keyof StorageFields)[]) {
        if (state.dirtyFields.has(field)) delete clean[field];
      }
      const visualValues = { ...state.visualValues, ...clean, storageDefaults };
      return {
        ...state,
        storageDefaults,
        baselineValues,
        visualValues,
        dirtyFields: getNextDirtyFields(state.dirtyFields, fields, visualValues, baselineValues),
      };
    }
    case 'clear_error':
      return { ...state, visualParseError: null };
    case 'load_error':
      return {
        ...state,
        visualParseError: action.error,
      };
    case 'set_values': {
      const nextValues = mergeVisualConfigValues(state.visualValues, action.values);
      const nextDirtyFields = getNextDirtyFields(
        state.dirtyFields,
        action.values,
        nextValues,
        state.baselineValues
      );

      return {
        ...state,
        visualValues: nextValues,
        dirtyFields: nextDirtyFields,
        apiKeyOrigins:
          nextValues.apiKeysText === state.visualValues.apiKeysText
            ? state.apiKeyOrigins
            : nextDirtyFields.has('apiKeysText')
              ? apiKeyRowOrigins(
                  splitApiKeysText(state.visualValues.apiKeysText),
                  splitApiKeysText(nextValues.apiKeysText),
                  state.apiKeyOrigins
                )
              : undefined,
      };
    }
    default:
      return state;
  }
}
