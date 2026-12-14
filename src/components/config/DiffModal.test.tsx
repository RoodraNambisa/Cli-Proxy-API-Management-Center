import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import { DiffModal } from './DiffModal';

const original = 'api-keys:\n  - fixture-before\n  - fixture-adjacent\nport: 1000\n';
const modified = original.replace('fixture-before', 'fixture-after');
const props = { open: true, original, modified, onCancel: vi.fn(), onConfirm: vi.fn() };
const show = () => screen.getByRole('button', { name: i18n.t('config_diff_privacy.show') });
const hide = () => screen.getByRole('button', { name: i18n.t('config_diff_privacy.hide') });
const dialog = () => screen.getByRole('dialog');

describe('DiffModal', () => {
  it('keeps the raw diff statistics and distinguishes a replacement from unchanged adjacent keys', () => {
    render(<DiffModal {...props} />);
    expect(dialog().innerHTML).not.toContain('fixture-');
    expect(dialog().textContent).toContain('+1');
    expect(dialog().textContent).toContain('-1');
    const lines = [...dialog().querySelectorAll('code')].map((code) => code.textContent);
    expect(lines).toEqual([
      'api-keys:',
      '  - ••••[1]',
      '  - ••••[3]',
      '  - ••••[2]',
      'port: 1000',
      ' ',
    ]);
    expect(show().getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(show());
    expect(hide().getAttribute('aria-pressed')).toBe('true');
    for (const text of ['fixture-before', 'fixture-after', 'fixture-adjacent']) {
      expect(dialog().textContent).toContain(text);
    }
    fireEvent.click(hide());
    expect(dialog().innerHTML).not.toContain('fixture-');
  });

  it('remasks when closed and reopened, and when replaced while open', () => {
    const { rerender } = render(<DiffModal {...props} />);
    fireEvent.click(show());
    rerender(<DiffModal {...props} open={false} />);
    expect(document.body.innerHTML).not.toContain('fixture-');
    rerender(<DiffModal {...props} />);
    expect(dialog().innerHTML).not.toContain('fixture-');
    fireEvent.click(show());
    rerender(<DiffModal {...props} modified={modified.replace('fixture-after', 'fixture-new')} />);
    expect(dialog().innerHTML).not.toContain('fixture-');
    expect(show().getAttribute('aria-pressed')).toBe('false');
  });

  it('keeps the parent save and cancel actions independent of the displayed text', () => {
    const save = vi.fn();
    const cancel = vi.fn();
    const onConfirm = () => save(modified, original);
    render(<DiffModal {...props} onConfirm={onConfirm} onCancel={cancel} />);
    fireEvent.click(screen.getByRole('button', { name: i18n.t('config_management.diff.confirm') }));
    expect(save).toHaveBeenCalledWith(modified, original);
    fireEvent.click(show());
    fireEvent.click(screen.getByRole('button', { name: i18n.t('common.cancel') }));
    expect(cancel).toHaveBeenCalledOnce();
    expect(save).toHaveBeenCalledOnce();
  });

  it.each([
    ['management path', '# remote-management:\n#   access-path: /fixture-path'],
    ['list with a note', '# api-keys:\n#   - fixture-first\n# Keep this note\n#   - fixture-next'],
    ['multiline secret', '# client-secret: |-\n#   fixture-line1\n#   fixture-line2'],
    ['custom header', '# headers:\n#   X-Custom-Signature: fixture-signature'],
  ])('masks a disabled %s next to an unrelated port change', (_, commented) => {
    const before = commented + '\nport: 1000\n';
    const after = before.replace('1000', '2000');
    const save = vi.fn();
    render(
      <DiffModal {...props} original={before} modified={after} onConfirm={() => save(after)} />
    );

    expect(dialog().innerHTML).not.toContain('fixture-');
    expect(dialog().textContent).toContain('port: 1000');
    expect(dialog().textContent).toContain('port: 2000');
    expect(show().getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(show());
    for (const value of commented.match(/fixture-[\w-]+/g) ?? []) {
      expect(dialog().textContent).toContain(value);
    }
    fireEvent.click(hide());
    expect(dialog().innerHTML).not.toContain('fixture-');
    fireEvent.click(screen.getByRole('button', { name: i18n.t('config_management.diff.confirm') }));
    expect(save).toHaveBeenCalledWith(after);
  });

  it('keeps ordinary comments and disabled public settings readable without a reveal control', () => {
    const before = '# headers:\n#   User-Agent: Public\n# A note about the port\nport: 1000';
    render(<DiffModal {...props} original={before} modified={before.replace('1000', '2000')} />);
    expect(dialog().textContent).toContain('#   User-Agent: Public');
    expect(dialog().textContent).toContain('# A note about the port');
    expect(screen.queryByRole('button', { name: i18n.t('config_diff_privacy.show') })).toBeNull();
  });

  it('uses both documents to protect unchanged context when the list owner changes', () => {
    const before = 'labels:\n  - fixture-context\n';
    render(
      <DiffModal {...props} original={before} modified={before.replace('labels', 'api-keys')} />
    );
    expect(dialog().innerHTML).not.toContain('fixture-context');
    fireEvent.click(show());
    expect(dialog().textContent).toContain('fixture-context');
  });

  it('shows no extra controls when no sensitive value is visible', () => {
    const before = 'api-key: fixture-far\na: 1\nb: 2\nc: 3\nd: 4\nport: 1000';
    const { rerender } = render(
      <DiffModal {...props} original={before} modified={before.replace('1000', '2000')} />
    );
    expect(dialog().textContent).toContain('port: 2000');
    expect(dialog().textContent).not.toContain('fixture-');
    expect(screen.queryByRole('button', { name: i18n.t('config_diff_privacy.show') })).toBeNull();
    rerender(<DiffModal {...props} original={before} modified={before} />);
    expect(dialog().textContent).toContain(i18n.t('config_management.diff.no_changes'));
    expect(screen.queryByRole('button', { name: i18n.t('config_diff_privacy.show') })).toBeNull();
  });
});

it('keeps conflict comparison masked and omits write actions', () => {
  render(<DiffModal {...props} onConfirm={undefined} />);
  expect(dialog().textContent).toContain(i18n.t('config_diff_privacy.title'));
  expect(dialog().innerHTML).not.toContain('fixture-');
  expect(
    screen.queryByRole('button', { name: i18n.t('config_management.diff.confirm') })
  ).toBeNull();
});

it('requires fresh confirmation for each unlimited request log change, including source edits', () => {
  const save = vi.fn();
  const next = {
    ...props,
    original: 'request-log: false',
    modified: 'request-log: true',
    onConfirm: save,
  };
  const { rerender } = render(<DiffModal {...next} />);
  const confirm = () =>
    screen.getByRole('button', {
      name: i18n.t('config_management.diff.confirm'),
    }) as HTMLButtonElement;
  const agree = () =>
    screen.getByRole('checkbox', { name: i18n.t('observability_workspace.confirm_unlimited') });
  expect(confirm().disabled).toBe(true);
  expect(screen.getByText(i18n.t('observability_workspace.unlimited_estimate'))).toBeTruthy();
  fireEvent.click(confirm());
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(agree());
  expect(confirm().disabled).toBe(false);
  fireEvent.click(confirm());
  expect(save).toHaveBeenCalledOnce();
  rerender(<DiffModal {...next} modified={next.modified + '\ndebug: true'} />);
  expect(confirm().disabled).toBe(true);
  fireEvent.click(agree());
  rerender(<DiffModal {...next} open={false} />);
  rerender(<DiffModal {...next} />);
  expect(confirm().disabled).toBe(true);
  rerender(<DiffModal {...next} modified={next.modified + '\nlogs-retention-days: 7'} />);
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(confirm().disabled).toBe(false);
  rerender(<DiffModal {...next} onConfirm={undefined} />);
  expect(screen.queryByRole('checkbox')).toBeNull();
});
