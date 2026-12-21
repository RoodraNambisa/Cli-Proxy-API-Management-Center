import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import type { CodexPlanTypeRefreshTask } from '@/types';
import { planRefreshState } from '../planRefreshState';
import { CodexPlanRefreshPanel } from './CodexPlanRefreshPanel';

afterEach(cleanup);
const t = i18n.getFixedT('zh-CN');

const task: CodexPlanTypeRefreshTask = {
  state: 'completed_with_errors',
  running: false,
  canRetryFailed: true,
  summary: { processed: 5, eligible: 5, updated: 0, unchanged: 0, skipped: 4, failed: 1 },
  results: [
    { name: 'legacy.json', status: 'failed', error: 'unavailable' },
    ...Array.from({ length: 4 }, (_, i) => ({
      name: `changed-${i}.json`,
      status: 'skipped',
      errorCategory: 'credential_changed',
      error: 'raw marker',
    })),
  ],
};

const view = (snapshot: CodexPlanTypeRefreshTask) => (
  <CodexPlanRefreshPanel
    data={{
      codexPlanRefreshTask: snapshot,
      codexPlanRefreshLoading: false,
      codexPlanRefreshStarting: false,
      codexPlanRefreshActionLoading: false,
      pauseCodexPlanTypeRefresh: vi.fn(),
      resumeCodexPlanTypeRefresh: vi.fn(),
      retryFailedCodexPlanTypeRefresh: vi.fn(),
      clearCodexPlanTypeRefresh: vi.fn(),
    }}
    disableControls={false}
    t={t}
  />
);

it('keeps all affected names accessible without displaying the raw conflict message', () => {
  const { rerender } = render(view(task));
  expect(screen.getByText('legacy.json')).toBeTruthy();
  expect(screen.getByText(/unavailable/)).toBeTruthy();
  expect(screen.queryByText(/raw marker/)).toBeNull();
  expect(
    screen.getAllByText(new RegExp(t('auth_files.codex_plan_refresh_target_changed')))
  ).toHaveLength(2);
  expect(screen.queryByText('changed-3.json')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: t('auth_files.pagination_next') }));
  expect(screen.getByText('changed-3.json')).toBeTruthy();
  rerender(view({ ...task, startedAt: 'later' }));
  expect(screen.getByText('legacy.json')).toBeTruthy();
});

it('shows changed targets even when there were no upstream failures', () => {
  render(
    view({
      ...task,
      state: 'completed',
      canRetryFailed: false,
      summary: { ...task.summary, failed: 0 },
      results: task.results.slice(1),
    })
  );
  expect(screen.getByText(t('auth_files.codex_plan_refresh_changed_summary'))).toBeTruthy();
  expect(screen.getByText('changed-0.json')).toBeTruthy();
});

it('treats pause requests as active and blocks competing commands', () => {
  expect(planRefreshState({ ...task, state: 'pause_requested' })).toMatchObject({
    active: true,
    display: 'pause_requested',
    terminal: false,
    clearBlocked: true,
    canPause: false,
    canResume: false,
  });
  expect(planRefreshState({ ...task, state: 'paused', running: true })).toMatchObject({
    active: true,
    clearBlocked: false,
    canResume: true,
    canPause: false,
  });
  expect(planRefreshState({ ...task, running: true })).toMatchObject({
    active: true,
    display: 'running',
    terminal: false,
  });
});
