import { defaultStorage, storageFields } from '../observabilityDefaults';
import type { VisualConfigValues } from '@/types/visualConfig';
import { DEFAULT_VISUAL_VALUES } from '@/types/visualConfig';
import { deepClone } from '@/features/config/document/yaml';
import { apiKeyRowOrigins, splitApiKeysText } from './apiKeys';
import { getNextDirtyFields } from '@/features/config/document/dirty';

type VisualConfigState = {
  visualValues: VisualConfigValues;
  baselineValues: VisualConfigValues;
  dirtyFields: Set<string>;
  apiKeyOrigins?: readonly number[];
  visualParseError: string | null;
};

type VisualConfigAction =
  | {
      type: 'load_success';
      values: VisualConfigValues;
    }
  | { type: 'clear_error' }
  | {
      type: 'load_error';
      error: string;
    }
  | {
      type: 'set_values';
      values: Partial<VisualConfigValues>;
    };

export function createInitialVisualConfigState(defaults = defaultStorage): VisualConfigState {
  const initialValues = deepClone({ ...DEFAULT_VISUAL_VALUES, ...storageFields(defaults) });
  return {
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
    case 'load_success':
      return {
        visualValues: action.values,
        baselineValues: deepClone(action.values),
        dirtyFields: new Set(),
        visualParseError: null,
      };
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
