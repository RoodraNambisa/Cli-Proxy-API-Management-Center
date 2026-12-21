import { captureTargets, unchangedNames, retryableSource } from '../selectionTargets';
import { act, renderHook } from '@testing-library/react';
import { it, expect, afterEach, vi } from 'vitest';
import { authFilesApi, chatGptWebApi, codexAgentIdentityApi } from '@/services/api';
import type { AuthFileItem } from '@/types';
import { useAuthFilesSelection } from './useAuthFilesSelection';
import { useAuthFilesBatchSettings } from './useAuthFilesBatchSettings';
import { useCodexAgentIdentityConversion } from './useCodexAgentIdentityConversion';

const a: AuthFileItem = { name: 'same.json', type: 'codex', credential_revision: 'first' };
const b: AuthFileItem = { ...a, credential_revision: 'second' };
const other: AuthFileItem = { name: 'other.json', type: 'codex', credential_revision: 'other' };
const options = () => ({
  disableControls: false,
  deselectAll: vi.fn(),
  replaceSelection: vi.fn(),
  loadFiles: vi.fn(async () => {}),
});
afterEach(() => vi.restoreAllMocks());

it('keeps a selection off-page but drops a replacement when it appears', () => {
  const current = () => true;
  const { result, rerender } = renderHook(
    (files: AuthFileItem[]) => useAuthFilesSelection(files, [], current),
    { initialProps: [a, other] }
  );
  act(() => result.current.selection.selectAllVisible([a, other]));
  rerender([{ ...a, disabled: true }]);
  expect(result.current.selection.selectedFiles).toEqual(new Set([a.name, other.name]));
  rerender([b]);
  expect(result.current.selection.selectedFiles).toEqual(new Set([other.name]));
  rerender([a]);
  expect(result.current.selection.selectedFiles).toEqual(new Set([other.name]));
});

it('does not silently retarget an open batch editor on list changes', async () => {
  const patch = vi
    .spyOn(authFilesApi, 'patchFieldsBatch')
    .mockResolvedValue({ status: 'ok', updated: 1, matched: 1, files: [a.name], failed: [] });
  const base = options();
  const { result, rerender } = renderHook(
    (files: AuthFileItem[]) => useAuthFilesBatchSettings({ ...base, files }),
    { initialProps: [a] }
  );
  act(() => result.current.openBatchSettings([a.name]));
  act(() => result.current.handleBatchSettingsChange('priority', '3'));
  rerender([b]);
  await act(async () => result.current.saveBatchSettings());
  expect(patch).not.toHaveBeenCalled();
  expect(result.current.batchSettings).toMatchObject({ open: true, priority: '3' });
});

it('uses the approved file revision even for a copy without field changes', async () => {
  const start = vi.spyOn(chatGptWebApi, 'startConversionTask').mockRejectedValue(new Error('stop'));
  const { result } = renderHook(() => useAuthFilesBatchSettings({ ...options(), files: [a] }));
  act(() => result.current.openBatchSettings([a.name]));
  act(() => result.current.handleBatchSettingsChange('createChatGptWebCopy', 'true'));
  await act(async () => result.current.saveBatchSettings());
  expect(start).toHaveBeenCalledWith([a.name], { [a.name]: a.credential_revision });
});

it('never copies a credential that failed the preceding patch', async () => {
  const start = vi.spyOn(chatGptWebApi, 'startConversionTask').mockRejectedValue(new Error('stop'));
  vi.spyOn(authFilesApi, 'patchFieldsBatch').mockResolvedValue({
    status: 'partial',
    updated: 1,
    matched: 2,
    files: [other.name],
    failed: [{ name: a.name, error: 'changed', status: 409, error_category: 'credential_changed' }],
  });
  const { result } = renderHook(() =>
    useAuthFilesBatchSettings({ ...options(), files: [a, other] })
  );
  act(() => result.current.openBatchSettings([a.name, other.name]));
  act(() => result.current.handleBatchSettingsChange('createChatGptWebCopy', 'true'));
  act(() => result.current.handleBatchSettingsChange('priority', '4'));
  await act(async () => result.current.saveBatchSettings());
  expect(start).toHaveBeenCalledWith([other.name], { [other.name]: other.credential_revision });
});

it('does not accept a different account for an open mode change', async () => {
  const start = vi
    .spyOn(codexAgentIdentityApi, 'startNamesTask')
    .mockRejectedValue(new Error('stop'));
  const base = options();
  const { result, rerender } = renderHook(
    (files: AuthFileItem[]) => useCodexAgentIdentityConversion({ ...base, files }),
    { initialProps: [a] }
  );
  act(() => result.current.openNames([a.name], 'agentIdentity'));
  rerender([b]);
  await act(async () => result.current.start());
  expect(start).not.toHaveBeenCalled();
  act(() => result.current.openNames([a.name], 'agentIdentity'));
  await act(async () => result.current.start());
  expect(start).toHaveBeenCalledWith([a.name], 'agentIdentity', {
    [a.name]: b.credential_revision,
  });
});

it('only reselects unresolved operations that still belong to the approved row', () => {
  const approved = captureTargets([a, other]);
  expect(unchangedNames([a.name, other.name], approved, [b, other])).toEqual([other.name]);
  expect(retryableSource({ status: 'failed', error_category: 'source_changed' })).toBe(false);
  expect(retryableSource({ status: 'failed', error_category: 'temporary_failure' })).toBe(true);
});

it('keeps a failed selection visible without starting a follow-up task against it', async () => {
  const start = vi.spyOn(chatGptWebApi, 'startConversionTask').mockRejectedValue(new Error('stop'));
  vi.spyOn(authFilesApi, 'patchFieldsBatch').mockResolvedValue({
    status: 'partial',
    updated: 0,
    matched: 1,
    files: [],
    failed: [{ name: a.name, error: 'changed', status: 409, error_category: 'credential_changed' }],
  });
  const base = options();
  const { result } = renderHook(() => useAuthFilesBatchSettings({ ...base, files: [a] }));
  act(() => result.current.openBatchSettings([a.name]));
  act(() => result.current.handleBatchSettingsChange('createChatGptWebCopy', 'true'));
  act(() => result.current.handleBatchSettingsChange('priority', '4'));
  await act(async () => result.current.saveBatchSettings());
  expect(start).not.toHaveBeenCalled();
  expect(result.current.batchSettings.failures).toHaveLength(1);
  expect(base.replaceSelection).toHaveBeenCalledWith([]);
});
