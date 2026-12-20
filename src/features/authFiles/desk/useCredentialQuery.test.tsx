import { act, renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import { authFilesApi } from '@/services/api/authFiles';
import type { AuthFileItem, AuthFilesResponse } from '@/types';
import { useCredentialDesk } from '../hooks/useCredentialDesk';
import { useCredentialQuery } from './useCredentialQuery';

vi.mock('@/services/api/client', () => ({
  apiClient: { captureConnection: () => ({ apiBase: 'fixture' }), setConfig: vi.fn() },
}));

const first: AuthFileItem = { name: 'first.json', type: 'codex', authIndex: 1 };
const second: AuthFileItem = { name: 'second.json', type: 'codex', authIndex: ' 2 ' };
const session = { connectionGenerationKey: 'first', isCurrentLayer: true };

function pendingSelection() {
  let finish!: (response: AuthFilesResponse) => void;
  const promise = new Promise<AuthFilesResponse>((resolve) => {
    finish = resolve;
  });
  return { promise, finish };
}

async function mountQuery() {
  const refreshKeyStats = vi.fn(async () => {});
  const feedback = { t: i18n.t, showNotification: vi.fn() };
  const view = renderHook(
    (scope) => {
      const desk = useCredentialDesk(true, true, scope.connectionGenerationKey);
      const query = useCredentialQuery(desk, scope, refreshKeyStats, feedback);
      return { desk, ...query };
    },
    {
      initialProps: session,
      wrapper: ({ children }) => <MemoryRouter>{children}</MemoryRouter>,
    }
  );
  await act(() => view.result.current.data.loadFiles());
  return { ...view, feedback };
}

beforeEach(() => {
  vi.spyOn(authFilesApi, 'getCodexPlanTypeRefreshStatus').mockRejectedValue({ status: 404 });
  vi.spyOn(authFilesApi, 'listPaged').mockImplementation(async ({ page }) => ({
    files: page === 1 ? [first] : [second],
    total: 2,
    pagination: { enabled: true, page, total_pages: 2 },
  }));
});

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('credential query selection', () => {
  it.each(['manual selection', 'query', 'connection', 'layer', 'unmount'])(
    'cancels and ignores a late cross-page reply after a change to %s',
    async (change) => {
      const pending = pendingSelection();
      const list = vi.spyOn(authFilesApi, 'listSelection').mockReturnValue(pending.promise);
      const { result, rerender, unmount, feedback } = await mountQuery();
      let completed!: Promise<void>;
      act(() => {
        completed = result.current.selection.selectFiltered();
      });
      expect(result.current.selection.selectingFiltered).toBe(true);
      expect(list.mock.calls[0][0]).toBe(result.current.desk.listParams);
      const signal = list.mock.calls[0][1];
      expect(signal?.aborted).toBe(false);
      if (change === 'manual selection') act(() => result.current.data.toggleSelect(first.name));
      if (change === 'query') act(() => result.current.desk.update({ filter: 'claude' }));
      if (change === 'connection') rerender({ ...session, connectionGenerationKey: 'next' });
      if (change === 'layer') rerender({ ...session, isCurrentLayer: false });
      if (change === 'unmount') unmount();

      expect(signal?.aborted).toBe(true);
      await act(async () => {
        pending.finish({ files: [second] });
        await completed;
      });
      expect(feedback.showNotification).not.toHaveBeenCalled();
      if (change === 'unmount') return;
      expect(result.current.selection.selectingFiltered).toBe(false);
      expect(result.current.selection.selectedNames).toEqual(
        change === 'manual selection' ? [first.name] : []
      );
      expect(result.current.operationFiles).not.toContain(second);
    }
  );

  it('leaves the later request busy when the superseded response arrives first', async () => {
    const earlier = pendingSelection();
    const later = pendingSelection();
    const list = vi
      .spyOn(authFilesApi, 'listSelection')
      .mockReturnValueOnce(earlier.promise)
      .mockReturnValueOnce(later.promise);
    const { result } = await mountQuery();
    let a!: Promise<void>;
    let b!: Promise<void>;
    act(() => {
      a = result.current.selection.selectFiltered();
    });
    act(() => {
      b = result.current.selection.selectFiltered();
    });
    expect(list.mock.calls[0][1]?.aborted).toBe(true);
    expect(list.mock.calls[1][1]?.aborted).toBe(false);
    await act(async () => {
      earlier.finish({ files: [first] });
      await a;
    });
    expect(result.current.selection.selected).toEqual([]);
    expect(result.current.selection.selectingFiltered).toBe(true);
    await act(async () => {
      later.finish({ files: [second] });
      await b;
    });
    expect(result.current.selection.selectingFiltered).toBe(false);
    expect(result.current.selection.selected).toEqual([second]);
    expect(result.current.selection.selectedIndex).toBe('2');
  });

  it('replaces off-page details with a newer page and forgets them after deselection', async () => {
    vi.spyOn(authFilesApi, 'listSelection').mockResolvedValue({
      files: [{ ...second, authIndex: 'stale', disabled: true }],
    });
    const { result, rerender } = await mountQuery();
    await act(() => result.current.selection.selectFiltered());
    expect(result.current.selection.selectedIndex).toBe('stale');
    act(() => result.current.desk.setPage(2));
    await act(() => result.current.data.loadFiles());
    expect(result.current.selection.selected).toEqual([second]);
    expect(result.current.selection.selectedIndex).toBe('2');
    act(() => result.current.desk.setPage(1));
    await act(() => result.current.data.loadFiles());
    expect(result.current.selection.selected).toEqual([second]);
    act(() => result.current.data.deselectAll());
    expect(result.current.operationFiles).toEqual([first]);
    act(() => result.current.data.toggleSelect(first.name));
    rerender({ ...session, connectionGenerationKey: 'next' });
    expect(result.current.selection.selectedNames).toEqual([]);
    expect(result.current.operationFiles).toEqual([]);
  });

  it('filters the legacy snapshot locally and only selects eligible matches', async () => {
    vi.mocked(authFilesApi.listPaged).mockResolvedValue({
      files: [
        first,
        { ...second, type: 'claude' },
        { name: 'virtual', type: 'codex', runtimeOnly: true },
      ],
    });
    const list = vi.spyOn(authFilesApi, 'listSelection').mockResolvedValue({ files: [] });
    const { result } = await mountQuery();
    act(() => result.current.desk.update({ filter: 'codex' }));
    expect(result.current.results.count).toBe(2);
    await act(() => result.current.selection.selectFiltered());
    expect(result.current.selection.selected).toEqual([first]);
    expect(list).not.toHaveBeenCalled();
  });
});
