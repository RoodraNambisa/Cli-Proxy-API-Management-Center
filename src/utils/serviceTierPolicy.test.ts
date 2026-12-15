import { describe, it, expect } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { parse } from 'yaml';
import { useVisualConfig } from '@/hooks/useVisualConfig';
import { buildAuthFileFieldsPatch } from '@/features/authFiles/hooks/useAuthFilesPrefixProxyEditor';
import {
  tierDraftKey,
  inheritedTier,
  setModelTier,
  validTierModel,
  readTierFields,
} from './serviceTierPolicy';
import { normalizeExecution, executionColumns, formatExecutionValue } from './usage/execution';

describe('service tier overrides', () => {
  it('treats reset and reordered overrides as clean without changing the patch', () => {
    const draft = setModelTier(setModelTier({}, 'model', 'force-fast'), 'model', 'inherit');
    expect(tierDraftKey(draft)).toBe(tierDraftKey(undefined));
    expect(draft).toEqual({ 'service-tier-models': null });
    const a = setModelTier(setModelTier({}, 'a', 'force-fast'), 'b', 'force-standard');
    const b = setModelTier(setModelTier({}, 'b', 'force-standard'), 'a', 'force-fast');
    expect(tierDraftKey(a)).toBe(tierDraftKey(b));
    expect(tierDraftKey({ ...a, 'service-tier-policy': 'force-standard' })).not.toBe(
      tierDraftKey(b)
    );
    expect(tierDraftKey(setModelTier(a, 'b', 'inherit'))).not.toBe(tierDraftKey(a));
  });
  it('uses the effective priority, then parent model and child defaults', () => {
    const routing = {
      'service-tier-policy': 'default-fast',
      'priority-overrides': [{ priority: -5, 'service-tier-policy': 'force-standard' }],
    } as const;
    const r = { ...routing, 'priority-overrides': [...routing['priority-overrides']] };
    expect(inheritedTier(r, 0)?.source).toBe('global');
    expect(inheritedTier(r, -5)).toEqual({ source: 'priority', value: 'force-standard' });
    const parent = setModelTier({ 'service-tier-policy': 'allow-client' }, 'm', 'force-fast');
    expect(inheritedTier(r, -5, {}, parent, 'm')?.source).toBe('channel-model');
    expect(inheritedTier(r, -5, {}, parent, 'M')?.source).toBe('channel');
    expect(
      inheritedTier(r, -5, { 'service-tier-policy': 'force-standard' }, parent, 'm')?.source
    ).toBe('credential');
    expect(inheritedTier(r, -5, { 'service-tier-policy': 'force-standard' }, parent)?.value).toBe(
      'allow-client'
    );
  });
  it('edits precise model overrides without changing scopes or unrelated auth fields', () => {
    const original = {
      'service-tier-policy': 'force-standard',
      'service-tier-models': { a: 'allow-client', b: 'force-fast' },
      note: 'saved',
    };
    const next = setModelTier(readTierFields(original), 'a', 'inherit');
    expect(buildAuthFileFieldsPatch(original, { ...original, ...next }, true, false)).toEqual({
      'service-tier-models': { b: 'force-fast' },
    });
    expect(buildAuthFileFieldsPatch(original, { note: 'saved' }, true, false)).toEqual({
      'service-tier-policy': null,
      'service-tier-models': null,
    });
    expect(validTierModel('channel/test.v1')).toBe(true);
    for (const bad of ['', 'model*', '?', 'with space', 'bad[0]', 'bad\\model', 'x'.repeat(257)])
      expect(validTierModel(bad)).toBe(false);
  });
  it('saves global and priority edits with comments and extensions, then clears each override', () => {
    const { result } = renderHook(() => useVisualConfig());
    const src =
      'routing:\n  strategy: random\n  priority-overrides:\n    - priority: 0\n      future-option: keep # untouched\n      strategy: random\n';
    act(() => result.current.loadVisualValuesFromYaml(src));
    expect(result.current.visualValues.routingServiceTierPolicy).toBe('inherit');
    act(() =>
      result.current.setVisualValues({
        routingServiceTierPolicy: 'default-fast',
        routingPriorityOverrides: result.current.visualValues.routingPriorityOverrides.map((r) => ({
          ...r,
          serviceTierPolicy: 'force-standard',
        })),
      })
    );
    expect(result.current.visualDirtyFields).toContain('routingServiceTierPolicy');
    const saved = result.current.applyVisualChangesToYaml(src);
    expect(saved).toContain('# untouched');
    expect(parse(saved).routing).toMatchObject({
      'service-tier-policy': 'default-fast',
      'priority-overrides': [
        { priority: 0, 'service-tier-policy': 'force-standard', 'future-option': 'keep' },
      ],
    });
    act(() => result.current.loadVisualValuesFromYaml(saved));
    act(() =>
      result.current.setVisualValues({
        routingServiceTierPolicy: 'inherit',
        routingPriorityOverrides: result.current.visualValues.routingPriorityOverrides.map((r) => ({
          ...r,
          serviceTierPolicy: undefined,
        })),
      })
    );
    const reset = result.current.applyVisualChangesToYaml(saved);
    expect(reset).not.toContain('service-tier-policy');
    expect(reset).toContain('future-option: keep');
  });
  it('identifies the source separately from client and wire tier', () => {
    const execution = normalizeExecution({
      request_service_tier: 'flex',
      effective_service_tier: 'default',
      service_tier_source: 'model',
    });
    expect(executionColumns([{ execution, media: {} }]).tiers).toEqual([
      'request_service_tier',
      'effective_service_tier',
      'service_tier_source',
    ]);
    expect(
      formatExecutionValue('service_tier_source', execution.service_tier_source, (x) => x)
    ).toBe('tier_policy.source_model');
  });
});
