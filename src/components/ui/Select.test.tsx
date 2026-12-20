import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { Select } from './Select';

const options = ['alpha', 'beta', 'gamma'].map((value) => ({ value, label: value }));
const button = () => screen.getByRole('button', { name: 'Model' });
const key = (key: string) => fireEvent.keyDown(button(), { key });
const active = () =>
  document.getElementById(button().getAttribute('aria-activedescendant') ?? '')?.textContent;

test('a reloaded list keeps the highlighted value and never points to a missing option', () => {
  const onChange = vi.fn();
  const element = (items: typeof options) => (
    <Select ariaLabel="Model" options={items} value="alpha" onChange={onChange} />
  );
  const view = render(element(options));
  key('Enter');
  key('End');
  expect(active()).toBe('gamma');
  view.rerender(element([options[2], options[1], options[0]]));
  expect(active()).toBe('gamma');
  view.rerender(element([options[0]]));
  expect(active()).toBe('alpha');
  view.rerender(element([]));
  expect(button().hasAttribute('aria-activedescendant')).toBe(false);
  key('Enter');
  expect(onChange).not.toHaveBeenCalled();
  view.rerender(element([options[1]]));
  key('Enter');
  expect(onChange).toHaveBeenCalledWith('beta');
});

test('disabled menus stay closed and a new selection wins after escape or outside click', () => {
  const onChange = vi.fn();
  const element = (value: string, disabled = false) => (
    <Select
      ariaLabel="Model"
      options={options}
      value={value}
      disabled={disabled}
      onChange={onChange}
    />
  );
  const view = render(element('alpha'));
  key('Enter');
  key('ArrowDown');
  expect(active()).toBe('beta');
  key('Escape');
  view.rerender(element('gamma'));
  fireEvent.click(button());
  expect(active()).toBe('gamma');
  key('Home');
  fireEvent.mouseDown(document.body);
  key('Enter');
  expect(active()).toBe('gamma');
  view.rerender(element('gamma', true));
  view.rerender(element('alpha'));
  expect(screen.queryByRole('listbox')).toBeNull();
  key('Enter');
  key('ArrowUp');
  expect(active()).toBe('gamma');
  key('Tab');
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(onChange).not.toHaveBeenCalled();
});
