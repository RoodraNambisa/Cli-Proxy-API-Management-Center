import { fireEvent, render, screen } from '@testing-library/react';
import { beforeAll, expect, it } from 'vitest';
import i18n from '@/i18n';
import type { ApiStats } from '@/utils/usage';
import { ApiDetailsCard } from './ApiDetailsCard';

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN');
});

const counts = { successCount: 1, failureCount: 0, hasOutcomeCounts: true };
const model = { ...counts, requests: 1, tokens: 120 };

function api(endpoint: string, tps?: number): ApiStats {
  return {
    ...counts,
    endpoint,
    totalRequests: 1,
    totalTokens: 120,
    totalCost: 0,
    performance: tps === undefined ? undefined : { tps, tps_samples: 1 },
    models: {},
  };
}

it('shows independent endpoint and model averages and sorts endpoints with unknowns last', () => {
  const detail = api('/alpha', 18.5);
  detail.models = {
    first: { ...model, performance: { tps: 25.5, tps_samples: 1 } },
    second: { ...model, performance: { tps: 12.5, tps_samples: 1 } },
    missing: model,
  };
  const rows = [api('/legacy'), api('/beta', 9.5), detail];
  render(<ApiDetailsCard apiStats={rows} loading={false} hasPrices={false} />);
  const order = () => screen.getAllByText(/^\//).map((el) => el.textContent);
  const sort = screen.getByRole('button', { name: i18n.t('throughput.average') });
  const toggle = screen.getByRole('button', { name: /alpha/ });
  expect(toggle.textContent).toContain('18.5');
  expect(screen.getByRole('button', { name: /legacy/ }).textContent).toContain('—');
  expect(screen.queryByText('first')).toBeNull();
  fireEvent.click(toggle);
  expect(screen.getByText('first').parentElement?.textContent).toContain('25.5');
  expect(screen.getByText('second').parentElement?.textContent).toContain('12.5');
  expect(screen.getByText('missing').parentElement?.textContent).toContain('—');
  fireEvent.click(sort);
  expect(order()).toEqual(['/alpha', '/beta', '/legacy']);
  fireEvent.click(sort);
  expect(order()).toEqual(['/beta', '/alpha', '/legacy']);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
});

it('can show model TPS without an endpoint average and skips empty groups', () => {
  const legacy = api('/legacy', -1);
  legacy.models = { old: model };
  const partial = api('/partial');
  partial.models = { known: { ...model, performance: { tps: 33.5, tps_samples: 1 } } };
  const { container } = render(
    <ApiDetailsCard apiStats={[legacy, partial]} loading={false} hasPrices />
  );
  fireEvent.click(screen.getByText('/legacy'));
  expect(container.textContent).not.toContain(i18n.t('throughput.average'));
  fireEvent.click(screen.getByText('/partial'));
  expect(screen.getByText('known').parentElement?.textContent).toContain('33.5');
});
