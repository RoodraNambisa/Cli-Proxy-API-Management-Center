import { describe, expect, test } from 'vitest';
import { normalizeUsageDetail } from '@/stores/useUsageStatsStore';
import { collectUsageDetails, collectUsageDetailsWithEndpoint } from '@/utils/usage';
import { normalizeEvidence } from '@/utils/usage/execution';
import { persistentState } from './persistent';

const state = (record: unknown) => persistentState(normalizeUsageDetail(record, 0));
const deadline_at = 1800000123;

describe('persistent request evidence', () => {
  test('keeps only protocol values and true flags across pages and both snapshot paths', () => {
    const persistent = {
      client: 'codex',
      outbound: 'responses',
      response: 'conflict',
      client_renewal: true,
      outbound_renewal: true,
      sent: true,
      client_clock: true,
      clock: true,
    };
    const execution = {
      response_effort: 'high',
      response_persistent: true,
      renewal_requested: true,
      deadline_at,
      deadline_reason: 'updated',
    };
    const record = {
      timestamp: '2026-12-15T01:00:00Z',
      persistent: { ...persistent, tools: ['private'], deadline_at: 123 },
      execution: { ...execution, persistent: { sent: true } },
    };
    const snapshot = { apis: { fixture: { models: { sample: { details: [record] } } } } };
    for (const detail of [
      normalizeUsageDetail(record, 0),
      collectUsageDetails(snapshot)[0],
      collectUsageDetailsWithEndpoint(snapshot)[0],
    ]) {
      expect(detail.persistent).toEqual(persistent);
      expect(detail.execution).toEqual(execution);
    }
    expect(normalizeEvidence({ persistent: { client: 'explicit' }, execution: [] })).toEqual({
      persistent: { client: 'explicit' },
    });
  });

  test('rejects malformed and empty evidence independently of execution', () => {
    for (const persistent of [
      undefined,
      null,
      false,
      'codex',
      [],
      {},
      {
        client: 'disabled',
        outbound: '24h',
        response: 'persistent',
        sent: 1,
        client_renewal: 'true',
        outbound_renewal: false,
        clock: {},
        client_clock: null,
      },
    ]) {
      const execution = { renewal_requested: false, response_persistent: false };
      expect(normalizeEvidence({ persistent, execution })).toEqual({ execution });
    }
  });

  test.each([
    ['activated', 'confirmed'],
    ['turn_start', 'turn_start'],
    ['updated', 'renewed'],
    ['inherited', 'previous_deadline'],
  ])('requires a valid deadline for %s', (deadline_reason, proof) => {
    const result = state({
      execution: { deadline_reason, deadline_at, response_persistent: true },
    });
    expect(result?.proof).toBe(proof);
    expect(result?.renewal).toBe(deadline_reason === 'updated' ? 'confirmed' : undefined);
    for (const value of [undefined, 0, -1, 2.5, deadline_at * 1000, '1800000123']) {
      expect(state({ execution: { deadline_reason, deadline_at: value } })).toBeUndefined();
    }
    expect(state({ execution: { deadline_reason, response_persistent: true } })?.proof).toBe(
      'reported'
    );
  });

  test('never guesses a deadline from an HTTP result, client context or a parameter echo', () => {
    expect(
      state({
        status_code: 200,
        budget: '24h',
        history: [{ renewal: true }],
        system_prompt: 'persistent',
        execution: { status: 'completed', attempts: 1 },
      })
    ).toBeUndefined();
    expect(state({ execution: { deadline_at } })?.proof).toBe('unconfirmed');
    expect(state({ execution: { deadline_at, deadline_reason: 'other' } })?.proof).toBe(
      'unconfirmed'
    );
    expect(state({ execution: { response_persistent: true } })?.proof).toBe('reported');
    expect(state({ execution: { response_effort: 'persistent' } })?.proof).toBe('reported');
    expect(
      state({
        execution: {
          deadline_at,
          deadline_reason: 'activated',
          incomplete_reason: 'reasoning_deadline_exceeded',
        },
      })?.proof
    ).toBe('exceeded');
  });

  test.each(['outbound_effort', 'outbound_update'])(
    'uses %s only in the right legacy context',
    (key) => {
      const execution = {
        [key]: 'disabled',
        client_effort: 'disabled',
        response_effort: 'disabled',
      };
      expect(state({ execution, reasoning_effort: 'disabled' })).toBeUndefined();
      expect(state({ work_mode: 'persistent', execution })).toMatchObject({
        outbound: 'codex',
        response: 'codex',
        proof: 'matched',
        issues: [],
      });
      expect(state({ work_mode: 'persistent', execution: { [key]: 'disabled' } })?.proof).toBe(
        'requested'
      );
      expect(state({ execution: { [key]: 'persistent' } })?.proof).toBe('requested');
    }
  );

  test('keeps sending, matching, echoing and conflicting evidence separate', () => {
    const persistent = { client: 'codex', outbound: 'codex' };
    expect(state({ persistent, status_code: 200 })?.proof).toBe('unconfirmed');
    expect(state({ persistent: { ...persistent, sent: false }, failed: true })?.proof).toBe(
      'unconfirmed'
    );
    expect(state({ persistent: { ...persistent, sent: true }, failed: true })?.proof).toBe('sent');
    expect(state({ persistent: { ...persistent, response: 'explicit' } })?.proof).toBe('mismatch');
    expect(state({ persistent: { response: 'codex' } })?.proof).toBe('reported');
    expect(
      state({
        persistent: { ...persistent, response: 'codex' },
        execution: { response_effort: 'high' },
      })?.proof
    ).toBe('matched');
  });

  test('compares fixed levels only when the provider returns comparable evidence', () => {
    const persistent = { outbound: 'responses', sent: true, clock: true };
    const execution = { outbound_effort: 'low', outbound_update: 'high' };
    for (const response_effort of [undefined, 'unknown', 'low', 'high']) {
      expect(state({ persistent, execution: { ...execution, response_effort } })?.proof).toBe(
        'sent'
      );
    }
    const different = { ...execution, response_effort: 'medium' };
    expect(state({ persistent, execution: different })?.proof).toBe('mismatch');
    expect(
      state({
        persistent: { ...persistent, response: 'responses' },
        execution: different,
      })?.proof
    ).toBe('matched');
    expect(
      state({
        persistent,
        execution: { ...different, response_persistent: true },
      })?.proof
    ).toBe('reported');
    const publicRequest = { persistent, work_mode: 'persistent' };
    expect(
      state({
        ...publicRequest,
        execution: { response_effort: 'disabled' },
      })
    ).toMatchObject({ proof: 'sent', response: undefined });
    expect(
      state({
        ...publicRequest,
        execution: { response_effort: 'persistent', response_persistent: true },
      })?.proof
    ).toBe('reported');
    expect(
      state({
        persistent: { outbound: 'codex', sent: true },
        execution: { outbound_effort: 'disabled', response_effort: 'medium' },
      })?.proof
    ).toBe('sent');
    expect(
      state({
        persistent: { outbound: 'codex', response: 'explicit' },
        execution: {
          outbound_effort: 'persistent',
          outbound_update: 'disabled',
          response_effort: 'persistent',
        },
      })?.proof
    ).toBe('reported');
  });

  test('identifies rewrites, conflicting parameters and dropped renewal or clock evidence', () => {
    const result = state({
      persistent: {
        client: 'conflict',
        outbound: 'responses',
        client_clock: true,
        client_renewal: true,
        sent: true,
      },
      execution: { deadline_at, deadline_reason: 'activated' },
    });
    expect(result?.issues).toEqual(['conflict', 'rewritten', 'renewal_lost', 'clock_lost']);
    expect(result).toMatchObject({ proof: 'confirmed', renewal: 'lost' });
    expect(state({ persistent: { client: 'codex', sent: true } })).toMatchObject({
      proof: 'unconfirmed',
      issues: ['removed'],
    });
    expect(state({ persistent: { outbound: 'responses' } })?.issues).toEqual(['clock_missing']);
    expect(state({ persistent: { outbound: 'responses', clock: true } })?.issues).toEqual([]);
  });

  test('does not invent a renewal side or require clock on legacy and renewal-only records', () => {
    expect(state({ execution: { renewal_requested: true } })).toMatchObject({
      proof: 'requested',
      renewal: 'requested',
      issues: [],
    });
    expect(state({ persistent: { client_renewal: true } })).toMatchObject({
      proof: 'unconfirmed',
      renewal: 'requested',
      issues: [],
    });
    expect(state({ persistent: { outbound_renewal: true } })).toMatchObject({
      proof: 'unconfirmed',
      renewal: 'outbound',
      issues: [],
    });
    expect(state({ persistent: { outbound_renewal: true, sent: true } })).toMatchObject({
      proof: 'sent',
      renewal: 'sent',
      issues: [],
    });
  });
});

test('keeps legacy synthesized effort separate from a literal protocol declaration', () => {
  const old = state({
    work_mode: 'persistent',
    execution: { client_effort: 'persistent', outbound_effort: 'persistent' },
  });
  expect(old?.proof).toBe('requested');
  expect(old?.protocol).toBeUndefined();
  expect(state({ persistent: { client: 'explicit', outbound: 'explicit' } })?.protocol).toBe(
    'explicit'
  );
});

test('a simultaneous public activation and renewal still requires the hosted clock', () => {
  const persistent = {
    client: 'responses',
    outbound: 'responses',
    outbound_renewal: true,
    client_renewal: true,
    sent: true,
  };
  expect(
    state({ persistent, execution: { effort_source: 'top_level', renewal_requested: true } })
      ?.issues
  ).toContain('clock_missing');
  expect(state({ persistent, execution: { renewal_requested: true } })?.issues).toEqual([]);
});
