import { useLayoutEffect, useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Modal } from '@/components/ui/Modal';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

async function settle() {
  await act(async () => {
    await Promise.resolve();
    vi.runOnlyPendingTimers();
  });
}

test.each([false, true])(
  'returns focus and unlocks on the same commit that hides the dialog, unmount=%s',
  async (unmount) => {
    const observe = vi.fn();
    function Page() {
      const [open, setOpen] = useState(false);
      useLayoutEffect(() => {
        if (!open) observe(document.activeElement, document.body.classList.contains('modal-open'));
      }, [open]);
      return (
        <>
          <button onClick={() => setOpen(true)}>Show help</button>
          {(!unmount || open) && <Modal open={open} onClose={() => setOpen(false)} title="Help" />}
        </>
      );
    }
    render(<Page />);
    const trigger = screen.getByRole('button', { name: 'Show help' });
    trigger.focus();
    fireEvent.click(trigger);
    await settle();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'common.close' }));
    expect(document.body.classList.contains('modal-open')).toBe(true);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('dialog').hasAttribute('inert')).toBe(true);
    await settle();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(observe).toHaveBeenLastCalledWith(trigger, false);
    expect(document.activeElement).toBe(trigger);
    expect(document.documentElement.classList.contains('modal-open')).toBe(false);
  }
);

test('deliberately moved focus survives a closing dialog', async () => {
  const view = (open: boolean) => (
    <>
      <button>Start</button>
      <button>Next page</button>
      <Modal open={open} onClose={vi.fn()} title="Help" />
    </>
  );
  const { rerender } = render(view(false));
  screen.getByRole('button', { name: 'Start' }).focus();
  rerender(view(true));
  await settle();
  rerender(view(false));
  const next = screen.getByRole('button', { name: 'Next page' });
  next.focus();
  await settle();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.activeElement).toBe(next);
});

test('nested help returns focus to the parent and leaves scrolling locked until the last dismissal', async () => {
  const view = (outer: boolean, inner: boolean) => (
    <>
      <button>Start</button>
      <Modal open={outer} onClose={vi.fn()} title="Editor">
        <button>Explain</button>
        {inner && <Modal open onClose={vi.fn()} title="Help" />}
      </Modal>
    </>
  );
  const { rerender } = render(view(false, false));
  const start = screen.getByRole('button', { name: 'Start' });
  start.focus();
  rerender(view(true, false));
  await settle();
  const explain = screen.getByRole('button', { name: 'Explain' });
  explain.focus();
  rerender(view(true, true));
  await settle();
  expect(screen.getByRole('dialog', { name: 'Help' }).contains(document.activeElement)).toBe(true);
  rerender(view(true, false));
  expect(document.activeElement).toBe(explain);
  expect(document.body.classList.contains('modal-open')).toBe(true);
  rerender(view(false, false));
  await settle();
  expect(document.activeElement).toBe(start);
  expect(document.body.classList.contains('modal-open')).toBe(false);
});

test('reopening during the exit keeps the original return target until the final dismissal', async () => {
  const view = (open: boolean) => (
    <>
      <button>Open</button>
      <Modal open={open} onClose={vi.fn()} title="Settings" />
    </>
  );
  const { rerender } = render(view(false));
  const button = screen.getByRole('button', { name: 'Open' });
  button.focus();
  rerender(view(true));
  await settle();
  rerender(view(false));
  await act(async () => {
    await Promise.resolve();
  });
  expect(screen.getByRole('dialog').hasAttribute('inert')).toBe(true);
  rerender(view(true));
  await settle();
  expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
  expect(document.body.classList.contains('modal-open')).toBe(true);
  rerender(view(false));
  await settle();
  expect(document.activeElement).toBe(button);
  expect(document.body.classList.contains('modal-open')).toBe(false);
});
