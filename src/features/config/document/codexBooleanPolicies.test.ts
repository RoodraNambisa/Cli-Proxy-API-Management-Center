import { expect, it } from 'vitest';
import { parse } from 'yaml';
import {
  CONFIG_PAGE_DEFINITIONS,
  configPageHasDirtyFields,
} from '@/components/config/configCatalog';
import { applyProviderSettings } from '@/services/api/transformCodex';
import { codexBooleanPolicies } from '@/types/codexBooleanPolicies';
import { DEFAULT_VISUAL_VALUES } from '@/configuration/visualDefaults';
import type { Config } from '@/types/config';
import { getNextDirtyFields } from './dirty';
import { readVisualDocument } from './read';
import { writeVisualDocument } from './write';

const codexPage = CONFIG_PAGE_DEFINITIONS.find((page) => page.id === 'provider-codex')!;
function apiSettings(codex: Record<string, unknown>) {
  const config: Pick<Config, 'codex'> = {};
  applyProviderSettings({ codex }, config);
  return config.codex!;
}

it('uses distinct form, YAML and management names', () => {
  for (const column of [0, 1, 2]) {
    expect(new Set(codexBooleanPolicies.map((row) => row[column])).size).toBe(
      codexBooleanPolicies.length
    );
  }
});

it.each(codexBooleanPolicies)(
  'round-trips %s through the same UI and API policy',
  (field, key, alias) => {
    expect(DEFAULT_VISUAL_VALUES[field]).toBe(false);
    expect(readVisualDocument('port: 8317\n')[field]).toBe(false);
    expect(apiSettings({})[alias]).toBe(alias === 'responseSteering' ? undefined : false);
    expect(apiSettings({ [key]: null, [alias]: true })[alias]).toBe(false);
    expect(apiSettings({ [alias]: true })[alias]).toBe(true);
    expect(() => apiSettings({ [key]: 'true' })).toThrow(key);
    expect(() => readVisualDocument('codex: {' + key + ': "true"}')).toThrow(key);

    const yaml = 'codex:\n  ' + alias + ': true # keep\n  custom: 9007199254740993\n';
    const before = readVisualDocument(yaml);
    expect(before[field]).toBe(true);
    const patch = { [field]: false };
    const next = { ...before, ...patch };
    const dirty = getNextDirtyFields(new Set(), patch, next, before);
    expect([...dirty]).toEqual([field]);
    expect(configPageHasDirtyFields(codexPage, [...dirty])).toBe(true);
    const saved = writeVisualDocument(yaml, next, before, dirty);
    expect(saved).toContain(key + ': false # keep');
    expect(saved).toContain('custom: 9007199254740993');
    expect(parse(saved).codex).not.toHaveProperty(alias);
    expect(readVisualDocument(saved)[field]).toBe(false);
    expect(getNextDirtyFields(dirty, { [field]: true }, before, before).size).toBe(0);
  }
);
