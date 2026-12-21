import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import { providerCredentialsApi } from '@/services/api/providerCredentials';
import { type CredentialValues } from '@/types/providerCredential';
import { channelPatch, type ChannelCapabilities } from './channelSubmission';
import { useChannelEditorDraft } from './useChannelEditorDraft';
import { applyCatalog, useChannelOperations } from './useChannelOperations';

const capabilities: ChannelCapabilities = {
  image: false,
  tiers: false,
  network: false,
  workModes: false,
  vertexArguments: false,
};

it('preserves inherited nulls and explicit zeroes while filtering unsupported fields', () => {
  const values: CredentialValues = {
    models: null,
    'models-mode': null,
    'api-key': '',
    'request-retry': 0,
    disabled: false,
    priority: 0,
    'service-tier-policy': null,
    'service-tier-models': null,
    'connection-pool': null,
    'disable-image-generation': false,
    'stream-function-call-arguments': true,
    has_api_key: true,
  };
  expect(channelPatch(values, capabilities, false, i18n.t)).toStrictEqual({
    models: null,
    'models-mode': null,
    'api-key': '',
    'request-retry': 0,
    disabled: false,
    priority: 0,
  });
  const supported = channelPatch(
    values,
    { ...capabilities, image: true, tiers: true },
    false,
    i18n.t
  );
  expect(supported).toMatchObject({
    'disable-image-generation': false,
    'service-tier-policy': null,
    'service-tier-models': null,
  });
});

it('retains model aliases and raw extensions through catalog selection and capability changes', () => {
  const original = { name: 'same', alias: 'public', thinking: { zeroAllowed: false, extra: 1 } };
  const another = { name: 'same', alias: 'other' };
  const partial = { name: '', alias: 'draft' };
  const next = applyCatalog(
    [original, partial, another, { name: 'drop', alias: '' }],
    [{ name: 'same' }, { name: 'added' }, { name: 'drop' }],
    new Set(['same', 'added'])
  );
  expect(next[0]).toBe(original);
  expect(next[1]).toBe(partial);
  expect(next[2]).toBe(another);
  expect(next[3]).toEqual({ name: 'added', alias: '' });
  expect(next).toHaveLength(4);
  const values = { models: next, 'models-mode': 'selected' };
  expect(() => channelPatch(values, capabilities, true, i18n.t)).toThrow(
    i18n.t('notification.openai_model_name_required')
  );
  const raw = channelPatch(values, capabilities, false, i18n.t);
  const serialized = channelPatch(values, { ...capabilities, workModes: true }, false, i18n.t);
  expect(raw.models?.[0]).toBe(original);
  expect(serialized.models?.[0].thinking).toEqual({ zero_allowed: false, extra: 1 });
  expect(original.thinking).toEqual({ zeroAllowed: false, extra: 1 });
});

it('serializes simultaneous actions and ignores a late create after unmount', async () => {
  let resolve!: (value: { id: string }) => void;
  const create = vi.spyOn(providerCredentialsApi, 'create').mockReturnValue(
    new Promise((done) => {
      resolve = done;
    })
  );
  const discover = vi.spyOn(providerCredentialsApi, 'discover').mockResolvedValue([]);
  const connection = { apiBase: 'fixture', managementKey: '', timeout: 1000 };
  const actions = { connection, capabilities, onSaved: vi.fn(), onClose: vi.fn(), t: i18n.t };
  const { result, unmount } = renderHook(() => {
    const draft = useChannelEditorDraft(undefined, connection);
    const operations = useChannelOperations(draft, actions);
    return { draft, operations };
  });
  act(() => result.current.draft.setScope('default'));
  let saved!: Promise<void>;
  act(() => {
    saved = result.current.operations.save();
    void result.current.operations.save();
    void result.current.operations.discovery.discover();
  });
  expect(create).toHaveBeenCalledTimes(1);
  expect(discover).not.toHaveBeenCalled();
  expect(result.current.operations.busy).toBe(true);
  const signal = create.mock.calls[0][3];
  expect(signal?.aborted).toBe(false);
  unmount();
  expect(signal?.aborted).toBe(true);
  resolve({ id: 'new' });
  await saved;
  expect(actions.onSaved).not.toHaveBeenCalled();
  expect(actions.onClose).not.toHaveBeenCalled();
});
