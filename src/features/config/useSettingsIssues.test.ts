import '@/i18n';
import { renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import {
  CONFIG_PAGE_DEFINITIONS,
  configPageHasDirtyFields,
} from '@/components/config/configCatalog';
import { DEFAULT_VISUAL_VALUES } from '@/types/visualConfig';
import { getVisualConfigValidationErrors } from './document/validation';
import { useSettingsIssues } from './useSettingsIssues';
import { readVisualDocument } from './document/read';

it('assigns every visual setting and validated path to exactly one page', () => {
  const fields = new Set([
    ...Object.keys(DEFAULT_VISUAL_VALUES),
    ...Object.keys(getVisualConfigValidationErrors(DEFAULT_VISUAL_VALUES)),
  ]);
  const missing = [...fields].filter(
    (field) =>
      CONFIG_PAGE_DEFINITIONS.filter((page) => configPageHasDirtyFields(page, [field])).length !== 1
  );
  expect(missing).toEqual([]);
});

it('counts only real validation failures on the page containing the control', () => {
  const { result } = renderHook(() =>
    useSettingsIssues({
      validationErrors: {
        codexBaseUrl: 'codex_base_url',
        codexTimeContext: 'codex_time_context',
        chatgptWebImageUsageModelProfiles: 'image_usage_profiles',
        chatgptWebAutoReloginQueueSize: 'integer',
        chatgptWebNAggregationConcurrency: 'integer',
        'routingAdmission.queue.max-waiting': 'integer',
        'routingAdmission.maxQueuedBytes': undefined,
        'nonRetryableErrors.0.code': undefined,
        'grok.headers': 'grok_headers',
      },
      baselineValues: readVisualDocument(''),
      values: DEFAULT_VISUAL_VALUES,
      onChange: () => {},
    })
  );
  expect(result.current.pageErrorCounts).toMatchObject({
    'provider-codex': 2,
    'provider-chatgpt-web': 3,
    'global-network': 1,
    'global-request': 0,
    'provider-grok': 1,
  });
});
