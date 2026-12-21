import { fireEvent, render, screen } from '@testing-library/react';
import { beforeAll, expect, test, vi } from 'vitest';
import i18n from '@/i18n';
import { Pager } from './Pager';

beforeAll(async () => {
  await i18n.changeLanguage('en');
});

test('hides a single page and clamps jumps while allowing an out-of-date page to recover', () => {
  const onPage = vi.fn();
  const { container, rerender } = render(<Pager page={1} size={20} total={1} onPage={onPage} />);
  expect(container.firstChild).toBeNull();
  rerender(<Pager page={9} size={20} total={3} onPage={onPage} />);
  fireEvent.click(screen.getByRole('button', { name: 'Previous page' }));
  expect(onPage).toHaveBeenLastCalledWith(1);
  rerender(<Pager page={4} size={10} total={102} onPage={onPage} className="toolbar" />);
  expect(screen.getByRole('group', { name: 'Page 4 of 11' }).classList.contains('toolbar')).toBe(
    true
  );
  const input = screen.getByRole('textbox', { name: 'Go to page' }) as HTMLInputElement;
  fireEvent.change(input, { target: { value: '99' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(onPage).toHaveBeenLastCalledWith(11);
});

test('Escape restores the page without closing the surrounding dialog or changing the selection', () => {
  const onPage = vi.fn();
  const onKeyDown = vi.fn();
  render(
    <div onKeyDown={onKeyDown}>
      <Pager page={2} size={10} total={90} onPage={onPage} />
    </div>
  );
  const input = screen.getByRole('textbox', { name: 'Go to page' }) as HTMLInputElement;
  fireEvent.change(input, { target: { value: '5' } });
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(input.value).toBe('2');
  expect(onKeyDown).not.toHaveBeenCalled();
  expect(onPage).not.toHaveBeenCalled();
});
