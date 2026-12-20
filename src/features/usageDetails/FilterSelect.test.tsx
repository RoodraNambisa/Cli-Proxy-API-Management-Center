import { StrictMode, useState, type ComponentProps } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { FilterSelect } from './FilterSelect';

const all = { value: '__all__', label: 'All channels' };
const north = { value: 'opaque-north', label: 'North' };
const west = { value: 'opaque-west', label: 'West' };
const options = [all, north, west] as const;
const label = 'Channel';
const placeholder = 'Find a channel';
const emptyLabel = 'No matching channels';
const trigger = () => screen.getByRole('button', { name: label });
const input = () => screen.getByRole<HTMLInputElement>('textbox', { name: placeholder });
const list = () => screen.getByRole('listbox', { name: label });
const option = (name: string) => within(list()).getByRole('option', { name });
const type = (value: string) => fireEvent.change(input(), { target: { value } });
const active = () => document.getElementById(input().getAttribute('aria-activedescendant') ?? '');

function mount(overrides: Partial<ComponentProps<typeof FilterSelect>> = {}) {
  const onOpenChange = vi.fn();
  const onChange = vi.fn();
  const onQueryChange = vi.fn();
  function Form(props: Partial<ComponentProps<typeof FilterSelect>>) {
    const [query, setQuery] = useState('');
    const [value, setValue] = useState(all.value);
    return (
      <StrictMode>
        <div style={{ overflow: 'hidden' }}>
          <FilterSelect
            label={label}
            placeholder={placeholder}
            emptyLabel={emptyLabel}
            value={value}
            options={options}
            onChange={(next) => {
              onChange(next);
              setValue(next);
            }}
            query={query}
            onQueryChange={(next) => {
              onQueryChange(next);
              setQuery(next);
            }}
            onOpenChange={onOpenChange}
            {...props}
          />
        </div>
        <button type="button">Outside</button>
      </StrictMode>
    );
  }
  const view = render(<Form {...overrides} />);
  return {
    ...view,
    update: (props: Partial<ComponentProps<typeof FilterSelect>>) =>
      view.rerender(<Form {...overrides} {...props} />),
    onOpenChange,
    onChange,
    onQueryChange,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

it('uses one trigger and a portalled search field, passing the supplied candidates through unchanged', () => {
  const { container, onChange, onOpenChange, onQueryChange } = mount();
  expect(trigger().textContent).toBe(all.label);
  expect(screen.queryByRole('textbox')).toBeNull();
  fireEvent.click(trigger());
  expect(trigger().getAttribute('aria-expanded')).toBe('true');
  expect(trigger().getAttribute('aria-controls')).toBe(list().id);
  expect(container.contains(list())).toBe(false);
  expect(document.activeElement).toBe(input());
  expect(input().placeholder).toBe(placeholder);
  expect(input().getAttribute('aria-controls')).toBe(list().id);
  expect(option(all.label).getAttribute('aria-selected')).toBe('true');
  type('an alias known only to the parent');
  expect(screen.getAllByRole('option').map((item) => item.textContent)).toEqual([
    all.label,
    north.label,
    west.label,
  ]);
  expect(list().innerHTML).not.toContain(north.value);
  fireEvent.click(option(north.label));
  expect(onChange.mock.calls).toEqual([[north.value]]);
  expect(onQueryChange.mock.calls).toEqual([['an alias known only to the parent'], ['']]);
  expect(onOpenChange.mock.calls).toEqual([[true], [false]]);
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(trigger().textContent).toBe(north.label);
  expect(document.activeElement).toBe(trigger());
  fireEvent.click(trigger());
  expect(input().value).toBe('');
  expect(active()).toBe(option(north.label));
  fireEvent.click(option(all.label));
  expect(onChange).toHaveBeenLastCalledWith(all.value);
  expect(trigger().textContent).toBe(all.label);
});

it('keeps focus in the input, wraps arrows, and selects by identity after a result reorder', () => {
  const { update, onChange } = mount();
  fireEvent.keyDown(trigger(), { key: 'ArrowDown' });
  expect(active()).toBe(option(all.label));
  fireEvent.keyDown(input(), { key: 'ArrowUp' });
  expect(active()).toBe(option(west.label));
  fireEvent.keyDown(input(), { key: 'ArrowDown' });
  expect(active()).toBe(option(all.label));
  fireEvent.keyDown(input(), { key: 'End' });
  expect(active()).toBe(option(west.label));
  fireEvent.keyDown(input(), { key: 'Home' });
  expect(active()).toBe(option(all.label));
  type('north alias');
  fireEvent.keyDown(input(), { key: 'ArrowDown' });
  expect(active()).toBe(option(north.label));
  update({ options: [all, west, north] });
  expect(active()).toBe(option(north.label));
  expect(document.activeElement).toBe(input());
  expect(option(all.label).getAttribute('aria-selected')).toBe('true');
  fireEvent.keyDown(input(), { key: 'Enter' });
  expect(onChange.mock.calls).toEqual([[north.value]]);
  expect(document.activeElement).toBe(trigger());
});

it('does not select the replacement for a highlighted option that disappears', () => {
  const { update, onChange } = mount();
  fireEvent.click(trigger());
  type('channel');
  fireEvent.keyDown(input(), { key: 'ArrowDown' });
  expect(active()).toBe(option(north.label));
  update({ options: [all, west] });
  expect(active()).toBeNull();
  fireEvent.keyDown(input(), { key: 'Enter' });
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.keyDown(input(), { key: 'ArrowDown' });
  fireEvent.keyDown(input(), { key: 'Enter' });
  expect(onChange.mock.calls).toEqual([[west.value]]);
});

it('respects composition and editing keys, and Enter after typing chooses a result before All', () => {
  const { onChange } = mount();
  fireEvent.keyDown(trigger(), { key: ' ' });
  type('北');
  for (const key of ['Enter', 'Escape', 'ArrowDown']) {
    expect(fireEvent.keyDown(input(), { key, isComposing: true })).toBe(true);
  }
  for (const key of [' ', 'Home', 'End']) {
    expect(fireEvent.keyDown(input(), { key })).toBe(true);
  }
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.keyDown(input(), { key: 'Enter' });
  expect(onChange.mock.calls).toEqual([[north.value]]);
});

it('preserves a filtered selection label and distinguishes loading, no results, and All', () => {
  const { update, onChange } = mount({ value: west.value });
  fireEvent.click(trigger());
  type('other');
  update({ loading: true, options: [all] });
  expect(trigger().textContent).toBe(west.label);
  expect(list().getAttribute('aria-busy')).toBe('true');
  expect(screen.queryByText(emptyLabel)).toBeNull();
  update({ options: [all] });
  expect(screen.getByText(emptyLabel)).toBeTruthy();
  expect(option(all.label).getAttribute('aria-selected')).toBe('false');
  fireEvent.keyDown(input(), { key: 'Enter' });
  expect(onChange).not.toHaveBeenCalled();
  update({ options: [] });
  fireEvent.keyDown(input(), { key: 'ArrowDown' });
  fireEvent.keyDown(input(), { key: 'Enter' });
  expect(screen.getByText(emptyLabel)).toBeTruthy();
  expect(onChange).not.toHaveBeenCalled();
  update({ options: [all, north] });
  fireEvent.keyDown(input(), { key: 'Enter' });
  expect(onChange.mock.calls).toEqual([[north.value]]);
});

it.each([
  { key: 'Escape', shiftKey: false },
  { key: 'Tab', shiftKey: false },
  { key: 'Tab', shiftKey: true },
])('restores the trigger for $key (shift=$shiftKey) without trapping Tab', ({ key, shiftKey }) => {
  const { onChange, onQueryChange, onOpenChange } = mount();
  fireEvent.keyDown(trigger(), { key: 'Enter' });
  type('temporary');
  expect(fireEvent.keyDown(input(), { key, shiftKey })).toBe(key === 'Tab');
  expect(document.activeElement).toBe(trigger());
  expect(onChange).not.toHaveBeenCalled();
  expect(onQueryChange).toHaveBeenLastCalledWith('');
  expect(onOpenChange.mock.calls).toEqual([[true], [false]]);
  expect(screen.queryByRole('listbox')).toBeNull();
});

it('dismisses on touch or outside focus without stealing focus, and clears on trigger close', () => {
  const { onOpenChange, onQueryChange } = mount();
  const outside = screen.getByRole('button', { name: 'Outside' });
  fireEvent.click(trigger());
  fireEvent.pointerDown(option(west.label), { pointerType: 'touch' });
  expect(list()).toBeTruthy();
  type('west');
  fireEvent.pointerDown(outside, { pointerType: 'touch' });
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(document.activeElement).not.toBe(trigger());
  fireEvent.click(trigger());
  act(() => outside.focus());
  expect(document.activeElement).toBe(outside);
  expect(screen.queryByRole('listbox')).toBeNull();
  fireEvent.click(trigger());
  type('last');
  fireEvent.click(trigger());
  expect(onQueryChange.mock.calls).toEqual([['west'], [''], ['last'], ['']]);
  expect(onOpenChange.mock.calls).toEqual([[true], [false], [true], [false], [true], [false]]);
});

it('switches filters on a synthetic click without sharing a query, list ID, or focus', () => {
  const first = mount();
  const second = mount({ label: 'Zone', placeholder: 'Find a zone' });
  fireEvent.click(trigger());
  const firstId = list().id;
  type('temporary');
  const zone = screen.getByRole('button', { name: 'Zone' });
  fireEvent.click(zone);
  expect(trigger().getAttribute('aria-expanded')).toBe('false');
  expect(document.getElementById(firstId)).toBeNull();
  expect(first.onOpenChange.mock.calls).toEqual([[true], [false]]);
  expect(first.onQueryChange).toHaveBeenLastCalledWith('');
  expect(second.onOpenChange.mock.calls).toEqual([[true]]);
  expect(second.onQueryChange).not.toHaveBeenCalled();
  const search = screen.getByRole<HTMLInputElement>('textbox', { name: 'Find a zone' });
  expect(document.activeElement).toBe(search);
  expect(search.value).toBe('');
  expect(search.getAttribute('aria-controls')).toBe(screen.getByRole('listbox').id);
  fireEvent.keyDown(search, { key: 'Escape' });
  expect(document.activeElement).toBe(zone);
});

it('closes once on disable, remains closed on re-enable, and removes an open popup on unmount', () => {
  const { update, unmount, onOpenChange, onQueryChange } = mount({ disabled: true });
  fireEvent.click(trigger());
  expect(onOpenChange).not.toHaveBeenCalled();
  update({ disabled: false });
  fireEvent.click(trigger());
  type('test');
  update({ disabled: true });
  expect(onQueryChange).toHaveBeenLastCalledWith('');
  update({ disabled: false });
  expect(screen.queryByRole('textbox')).toBeNull();
  fireEvent.click(trigger());
  type('again');
  unmount();
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(onQueryChange).toHaveBeenLastCalledWith('');
  expect(onOpenChange.mock.calls).toEqual([[true], [false], [true], [false]]);
});

it('fits the visual viewport on both sides of the trigger and detaches observers and listeners', () => {
  const viewport = Object.assign(new EventTarget(), {
    width: 330,
    height: 580,
    offsetLeft: 0,
    offsetTop: 0,
  });
  vi.stubGlobal('visualViewport', viewport);
  const observe = vi.fn();
  const disconnect = vi.fn();
  vi.stubGlobal('ResizeObserver', class {
    observe = observe;
    disconnect = disconnect;
  });
  const { unmount } = mount();
  const button = trigger();
  const bounds = vi.spyOn(button, 'getBoundingClientRect');
  bounds.mockReturnValue(new DOMRect(260, 34, 60, 38));
  fireEvent.click(button);
  const panel = list().parentElement!;
  const px = (value: string) => Number.parseFloat(value);
  expect(observe).toHaveBeenCalledWith(button);
  expect(px(panel.style.left) + px(panel.style.width)).toBeLessThanOrEqual(viewport.width - 8);
  expect(px(panel.style.top)).toBeGreaterThanOrEqual(72);
  expect(px(panel.style.top) + px(panel.style.maxHeight)).toBeLessThan(viewport.height);

  bounds.mockReturnValue(new DOMRect(-10, 520, 440, 38));
  fireEvent.scroll(button.parentElement!);
  expect(px(panel.style.left)).toBe(8);
  expect(px(panel.style.width)).toBe(viewport.width - 16);
  const bottomEdge = window.innerHeight - px(panel.style.bottom);
  expect(bottomEdge).toBeLessThan(520);
  expect(bottomEdge - px(panel.style.maxHeight)).toBeGreaterThanOrEqual(8);

  // The keyboard leaves less than a full list on either side.
  viewport.offsetLeft = 22;
  viewport.offsetTop = 90;
  viewport.width = 210;
  viewport.height = 184;
  bounds.mockReturnValue(new DOMRect(48, 154, 120, 38));
  viewport.dispatchEvent(new Event('resize'));
  expect(px(panel.style.left)).toBeGreaterThanOrEqual(30);
  expect(px(panel.style.top)).toBeGreaterThanOrEqual(98);
  expect(px(panel.style.top) + px(panel.style.maxHeight)).toBeLessThanOrEqual(266);
  expect(px(panel.style.left) + px(panel.style.width)).toBeLessThanOrEqual(224);
  bounds.mockClear();
  fireEvent.scroll(list());
  expect(bounds).not.toHaveBeenCalled();
  unmount();
  expect(disconnect).toHaveBeenCalledOnce();
  fireEvent.scroll(window);
  fireEvent.resize(window);
  viewport.dispatchEvent(new Event('scroll'));
  viewport.dispatchEvent(new Event('resize'));
  expect(bounds).not.toHaveBeenCalled();
});
