import { fireEvent, render, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import type { AuthFileItem } from '@/types';
import { formatDateTime } from '@/utils/format';
import { AuthFileCard, type AuthFileCardProps } from '../components/AuthFileCard';
import {
  describeCardHealth,
  describeCardProvider,
  describeWebLifecycle,
  readLifecycle,
} from './cardState';

vi.mock('@/services/api/client', () => ({
  apiClient: { captureConnection: () => ({ apiBase: 'fixture' }), setConfig: vi.fn() },
}));

beforeAll(async () => {
  await i18n.changeLanguage('en');
});

const until = '2026-10-06T00:00:00Z';
const asOf = Date.parse(until) - 1000;
const web: AuthFileItem = {
  name: 'web.json',
  type: 'chatgpt-web',
  lifecycle_state: 'active',
  account_info_recovery_state: 'relogin_pending',
  account_info_manual_recheckable: true,
};

function propsFor(file: AuthFileItem): AuthFileCardProps {
  return {
    file,
    cooldownAsOfMs: asOf,
    compact: false,
    selected: false,
    resolvedTheme: 'light',
    disableControls: false,
    deleting: null,
    statusUpdating: {},
    xaiFieldsUpdating: {},
    quotaFilterType: null,
    keyStats: { bySource: {}, byAuthIndex: {} },
    statusBarCache: new Map(),
    usageSummaryCache: new Map(),
    usageLoading: false,
    onShowModels: vi.fn(),
    onDownload: vi.fn(),
    onOpenPrefixProxyEditor: vi.fn(),
    onDelete: vi.fn(),
    onToggleXaiField: vi.fn(),
    onChatGptWebAccountInfoRefresh: vi.fn(),
    onChatGptWebRelogin: vi.fn(),
  };
}

describe('credential card state', () => {
  it.each(['zh-CN', 'zh-TW', 'en', 'ru'])(
    'keeps recovery, lifecycle and disabled badge priorities separate in %s',
    (locale) => {
      const t = i18n.getFixedT(locale);
      const file = { ...web, token_only: true, source_missing: true };
      const provider = describeCardProvider(file, null);
      const status = describeWebLifecycle(file, readLifecycle(file), t);
      expect(status.heading).toBe(t('auth_files.chatgpt_web_source_missing_state'));
      expect(describeCardHealth(file, provider, status, t)).toMatchObject({
        label: t('auth_files.chatgpt_web_recovery_states.relogin_pending'),
        tone: 'warning',
      });

      const critical = { ...file, lifecycle_state: ' DEAD ' };
      const dead = describeWebLifecycle(critical, readLifecycle(critical), t);
      expect(dead.heading).toBe(t('auth_files.chatgpt_web_lifecycle_dead'));
      expect(describeCardHealth(critical, provider, dead, t).label).toBe(dead.heading);
      expect(describeCardHealth({ ...critical, disabled: true }, provider, dead, t)).toMatchObject({
        label: t('auth_files.health_status_disabled'),
        tone: 'disabled',
      });
    }
  );

  it('suppresses a stale healthy note on a renewal warning and retains the HTTP code', () => {
    const file: AuthFileItem = {
      name: 'renew.json',
      type: 'codex',
      status_message: ' Ready ',
      requires_sign_in: true,
      last_error_status_code: '401',
    };
    const provider = describeCardProvider(file, 'claude');
    expect(provider.quotaType).toBe('codex');
    expect(describeCardHealth(file, provider, undefined, i18n.t)).toMatchObject({
      label: i18n.t('codex_renewal.sign_in_required'),
      tone: 'warning',
      httpStatus: 401,
      message: '',
    });
    expect(describeCardProvider({ ...file, type: 'claude' }, 'codex').quotaType).toBeNull();
  });

  it('keeps the two Web refresh controls in sync while preserving the open diagnostic', () => {
    const file = { ...web, last_diagnostic: { stage: 'read', http_status: 429 } };
    const props = propsFor(file);
    const { rerender } = render(<AuthFileCard {...props} />);
    const refresh = () =>
      screen.getByRole('button', { name: i18n.t('auth_files.chatgpt_web_account_refresh_one') });
    const recheck = () =>
      screen.getByRole('button', { name: i18n.t('auth_files.chatgpt_web_manual_recheck') });
    const diagnostic = screen
      .getByText(i18n.t('auth_files.chatgpt_web_diagnostic_title'))
      .closest('details');
    expect(diagnostic).toBeTruthy();
    diagnostic?.setAttribute('open', '');
    fireEvent.click(refresh());
    fireEvent.click(recheck());
    expect(props.onChatGptWebAccountInfoRefresh).toHaveBeenCalledTimes(2);
    expect(props.onChatGptWebAccountInfoRefresh).toHaveBeenLastCalledWith(file);

    rerender(<AuthFileCard {...props} chatGptWebAccountInfoRefreshBusy />);
    expect(refresh().hasAttribute('disabled')).toBe(true);
    expect(recheck().hasAttribute('disabled')).toBe(true);
    expect(screen.getByText('HTTP 429 · read').closest('details')?.open).toBe(true);

    rerender(<AuthFileCard {...props} compact chatGptWebAccountInfoRefreshUnsupported />);
    expect(refresh().title).toBe(i18n.t('auth_files.chatgpt_web_account_refresh_unsupported'));
    expect(recheck().hasAttribute('disabled')).toBe(true);
    expect(screen.queryByText('HTTP 429 · read')).toBeNull();
    fireEvent.click(
      screen.getAllByRole('button', { name: i18n.t('auth_files.chatgpt_web_relogin') })[0]
    );
    expect(props.onChatGptWebRelogin).toHaveBeenCalledWith(file);
  });

  it('hides only a duplicate model cooldown, preserving uploads and account-wide limits', () => {
    const file = {
      ...web,
      cooldown_active: true,
      cooldown_until: until,
      cooldown_scope: 'model',
      cooldown_model_count: 2,
      upload_cooldown_active: true,
      upload_cooldown_until: until,
    };
    const props = propsFor(file);
    const time = formatDateTime(new Date(until));
    const upload = i18n.t('auth_files.upload_cooldown_until', { until: time });
    const account = i18n.t('auth_files.cooldown_auth_until', { until: time });
    const model = i18n.t('auth_files.cooldown_models_until', { until: time, count: 2 });
    const { rerender } = render(<AuthFileCard {...props} />);
    fireEvent.click(screen.getByText(model));
    expect(props.onShowModels).toHaveBeenCalledWith(file);
    const exhausted = { ...file, quota_state: ' Exhausted ' };
    rerender(<AuthFileCard {...props} file={exhausted} />);
    expect(screen.queryByText(model)).toBeNull();
    expect(screen.getByText(upload)).toBeTruthy();

    const cooling = { ...exhausted, cooldown_scope: 'auth' };
    rerender(<AuthFileCard {...props} file={cooling} />);
    expect(screen.getByText(account)).toBeTruthy();
    expect(screen.getByText(upload)).toBeTruthy();
    rerender(<AuthFileCard {...props} file={cooling} cooldownAsOfMs={Date.parse(until)} />);
    expect(screen.queryByText(account)).toBeNull();
    expect(screen.queryByText(upload)).toBeNull();
  });
});
