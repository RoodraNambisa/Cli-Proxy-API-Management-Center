import { createRef } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ModelMappingDiagram, type ModelMappingDiagramRef } from './ModelMappingDiagram';

vi.mock('@/stores', () => ({ useThemeStore: () => 'light' }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const modelAlias = {
  P: [
    { name: 'Beta', alias: 'Shared' },
    { name: ' Alpha ', alias: ' Red ' },
    { name: 'Alpha', alias: 'Shared' },
  ],
  p: [{ name: 'ALPHA', alias: 'Red', fork: true }],
};
const item = (name: string) => screen.getByTitle(name).parentElement!;
const label = (action: string) => 'oauth_model_alias.diagram_' + action;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('positions shared links once per pass, coalesces resize events and cleans up on unmount', () => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
  const observe = vi.fn();
  const disconnect = vi.fn();
  let resize!: () => void;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe = observe;
      disconnect = disconnect;
    }
  );
  const ref = createRef<ModelMappingDiagramRef>();
  const { container, unmount } = render(<ModelMappingDiagram modelAlias={modelAlias} ref={ref} />);
  const svg = container.querySelector('svg')!;
  const provider = screen.getByText('P').parentElement!;
  const place = (element: Element, x: number, y: number) =>
    vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(new DOMRect(x, y, 100, 20));
  place(svg.parentElement!, 10, 20);
  place(provider, 10, 70);
  place(item('Alpha'), 210, 40);
  place(item('Beta'), 210, 70);
  place(item('Red'), 510, 90);
  const shared = place(item('Shared'), 510, 40);
  const frame = () =>
    act(() => {
      vi.advanceTimersToNextFrame();
    });

  frame();
  expect(shared).toHaveBeenCalledOnce();
  expect(provider.parentElement!.style.height).toBe('50px');
  expect(svg.children).toHaveLength(5);
  expect(svg.children[2].getAttribute('d')).toBe('M 300 30 C 400 30, 400 80, 500 80');
  frame(); // Reposition provider anchors after the height has been applied.
  shared.mockClear();
  resize();
  window.dispatchEvent(new Event('resize'));
  resize();
  frame();
  expect(shared).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);

  fireEvent.click(screen.getByRole('button', { name: label('collapse') }));
  act(() => ref.current!.refreshLayout());
  expect(svg.children).toHaveLength(0);
  expect(shared).toHaveBeenCalledOnce();
  expect(observe).toHaveBeenCalledOnce();
  resize();
  unmount();
  expect(disconnect).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it('links in either drag direction and ignores duplicate links', () => {
  const onUpdate = vi.fn();
  render(
    <ModelMappingDiagram
      modelAlias={modelAlias}
      allProviderModels={{ P: [{ id: 'Gamma' }] }}
      onUpdate={onUpdate}
    />
  );
  function drag(from: string, to: string) {
    const dataTransfer = { setData: vi.fn() };
    fireEvent.dragStart(item(from), { dataTransfer });
    fireEvent.dragOver(item(to), { dataTransfer });
    fireEvent.drop(item(to), { dataTransfer });
    fireEvent.dragEnd(item(from), { dataTransfer });
  }
  drag('Alpha', 'Red');
  drag('Shared', 'Beta');
  drag('Beta', 'Red');
  drag('Shared', 'Gamma');
  expect(onUpdate.mock.calls).toEqual([
    ['P', 'Beta', 'Red'],
    ['P', 'Gamma', 'Shared'],
  ]);
});

it('clears a touch selection when its source disappears', () => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('coarse') }));
  const onUpdate = vi.fn();
  const { rerender } = render(<ModelMappingDiagram modelAlias={modelAlias} onUpdate={onUpdate} />);
  fireEvent.click(item('Beta'));
  rerender(
    <ModelMappingDiagram
      modelAlias={{ P: [{ name: 'Alpha', alias: 'Red' }] }}
      onUpdate={onUpdate}
    />
  );
  fireEvent.click(item('Red'));
  expect(onUpdate).not.toHaveBeenCalled();
  rerender(<ModelMappingDiagram modelAlias={modelAlias} onUpdate={onUpdate} />);
  fireEvent.click(item('Red'));
  fireEvent.click(item('Beta'));
  expect(onUpdate.mock.calls).toEqual([['P', 'Beta', 'Red']]);
});

it('rejects an existing alias and submits a trimmed rename with Enter', async () => {
  const onRenameAlias = vi.fn();
  render(<ModelMappingDiagram modelAlias={modelAlias} onRenameAlias={onRenameAlias} />);
  fireEvent.contextMenu(item('Shared'));
  fireEvent.click(screen.getByText(label('rename')));
  const input = await screen.findByRole('textbox');
  function submit(value: string) {
    fireEvent.change(input, { target: { value } });
    fireEvent.keyDown(input, { key: 'Enter' });
  }
  submit(' Red ');
  expect(screen.getByText(label('alias_exists'))).toBeTruthy();
  await act(async () => submit(' red '));
  expect(onRenameAlias.mock.calls).toEqual([['Shared', 'red']]);
});
