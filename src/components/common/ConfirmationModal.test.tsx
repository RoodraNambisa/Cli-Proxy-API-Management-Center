import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import '@/i18n';
import { useAuthStore } from '@/stores/useAuthStore';
import { useNotificationStore } from '@/stores/useNotificationStore';
import { ConfirmationModal } from './ConfirmationModal';

const notices = useNotificationStore.getState;
function open(name: string, onConfirm: () => void | Promise<void>, onCancel?: () => void) {
  act(() =>
    notices().showConfirmation({
      title: name,
      message: 'example',
      confirmText: 'apply',
      cancelText: 'stop',
      onConfirm,
      onCancel,
    })
  );
}
function work() {
  let done!: () => void;
  const promise = new Promise<void>((resolve) => {
    done = resolve;
  });
  return { done, promise };
}

afterEach(() => {
  cleanup();
  useAuthStore.getState().logout();
  notices().clearAll();
  notices().hideConfirmation();
  vi.restoreAllMocks();
});

it('a delayed confirmation cannot dismiss a replacement', async () => {
  render(<ConfirmationModal />);
  const a = work();
  open('first', () => a.promise);
  fireEvent.click(screen.getByText('apply'));
  const next = vi.fn();
  open('second', next);
  await act(async () => {
    a.done();
    await a.promise;
  });
  expect(notices().confirmation.options?.title).toBe('second');
  await act(async () => {
    fireEvent.click(screen.getByText('apply'));
  });
  expect(next).toHaveBeenCalledTimes(1);
});

it('cancelling can open another prompt synchronously', () => {
  render(<ConfirmationModal />);
  open('one', vi.fn(), () => open('two', vi.fn()));
  fireEvent.click(screen.getByText('stop'));
  expect(notices().confirmation.options?.title).toBe('two');
});

it('retires outstanding decisions and notifications before the next login', () => {
  render(<ConfirmationModal />);
  const old = vi.fn();
  open('first', old);
  act(() => {
    notices().showNotification('previous-account', 'info', 0);
    useAuthStore.getState().logout();
  });
  expect(notices().confirmation.options).toBeNull();
  expect(notices().notifications).toEqual([]);
  expect(old).not.toHaveBeenCalled();
});

it('does not keep an old decision when the active server changes identity', () => {
  render(<ConfirmationModal />);
  open('first', vi.fn());
  act(() => {
    window.dispatchEvent(new Event('server-identity-mismatch'));
  });
  expect(notices().confirmation.options).toBeNull();
});

it('only the current prompt can start a write or change loading state', async () => {
  const old = work();
  const apply = vi.fn(() => old.promise);
  open('a', apply);
  const a = notices().confirmation;
  const first = notices().confirm(a);
  await notices().confirm(a);
  expect(apply).toHaveBeenCalledTimes(1);
  const current = work();
  open('b', () => current.promise);
  const second = notices().confirm(notices().confirmation);
  old.done();
  await first;
  expect(notices().confirmation).toMatchObject({ isLoading: true, options: { title: 'b' } });
  notices().cancel(a);
  expect(notices().confirmation.isOpen).toBe(true);
  current.done();
  await second;
  expect(notices().confirmation.isOpen).toBe(false);
});
it('restores a failed operation only while the prompt still belongs to its owner', async () => {
  const apply = vi.fn().mockRejectedValueOnce(new Error('retry')).mockResolvedValueOnce(undefined);
  open('retry', apply);
  await notices().confirm(notices().confirmation);
  expect(notices().confirmation).toMatchObject({ isOpen: true, isLoading: false });
  await notices().confirm(notices().confirmation);
  expect(notices().confirmation.isOpen).toBe(false);
});
