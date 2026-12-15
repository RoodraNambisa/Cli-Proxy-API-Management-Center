import {
  isFixedEffort,
  type PersistentProtocol,
  type RequestEvidence,
  type UsageExecution,
  type UsageExecutionInfo,
} from '@/utils/usage/execution';

// In older records "disabled" can also mean reasoning was disabled by another provider.
function legacyMode(
  base?: string,
  update?: string,
  persistent?: boolean
): PersistentProtocol | undefined {
  if (persistent && (base === 'disabled' || update === 'disabled')) return 'codex';
}

function deadlineProof(e?: UsageExecutionInfo) {
  if (!e?.deadline_at) return;
  switch (e.deadline_reason) {
    case 'activated':
      return 'confirmed';
    case 'turn_start':
      return 'turn_start';
    case 'updated':
      return 'renewed';
    case 'inherited':
      return 'previous_deadline';
  }
}

type Issue = 'conflict' | 'rewritten' | 'removed' | 'renewal_lost' | 'clock_lost' | 'clock_missing';

// Derive once per normalized record. Never synthesize wire fields for legacy exports.
export function persistentState(detail: UsageExecution & RequestEvidence) {
  const { execution: e, persistent: p } = detail;
  const legacy = detail.work_mode === 'persistent';
  // A pre-protocol snapshot could synthesize "persistent" from a 24h
  // deadline. It identifies the mode, but the wire protocol is unknown.
  const legacyPersistent =
    !p &&
    (e?.client_effort === 'persistent' ||
      e?.client_update === 'persistent' ||
      e?.outbound_effort === 'persistent' ||
      e?.outbound_update === 'persistent');
  const client = p ? p.client : legacyMode(e?.client_effort, e?.client_update, legacy);
  const outbound = p ? p.outbound : legacyMode(e?.outbound_effort, e?.outbound_update, legacy);
  const response =
    p?.response ??
    (e?.response_effort === 'persistent'
      ? 'explicit'
      : legacyMode(e?.response_effort, undefined, outbound === 'codex' || (!p && legacy)));
  const deadline = deadlineProof(e);
  const expired = e?.incomplete_reason === 'reasoning_deadline_exceeded';
  const renewal = p?.client_renewal || p?.outbound_renewal || e?.renewal_requested;
  if (
    !client &&
    !outbound &&
    !response &&
    !legacy &&
    !legacyPersistent &&
    detail.reasoning_effort !== 'persistent' &&
    !expired &&
    !e?.deadline_at &&
    !e?.response_persistent &&
    !renewal
  )
    return;

  const issues: Issue[] = [];
  if (client === 'conflict' || outbound === 'conflict' || response === 'conflict')
    issues.push('conflict');
  if (p?.client && p.outbound && p.client !== p.outbound) issues.push('rewritten');
  if (
    p?.client &&
    !p.outbound &&
    (p.sent || e?.transform === 'removed' || e?.outbound_effort || e?.outbound_update)
  )
    issues.push('removed');
  const lost = p?.client_renewal && !p.outbound_renewal && (p.sent || p.outbound);
  if (lost) issues.push('renewal_lost');
  // The tool belongs to the public request. A renewal can travel on its own.
  if ((p?.outbound === 'responses' || p?.outbound === 'conflict') && !p.clock) {
    if (p.client_clock) issues.push('clock_lost');
    else if (
      p.outbound === 'responses' &&
      (!p.outbound_renewal || (e?.effort_source === 'top_level' && !e.outbound_effort))
    ) {
      issues.push('clock_missing');
    }
  }

  function renewalStatus() {
    if (deadline === 'renewed') return 'confirmed';
    if (lost) return 'lost';
    if (p?.outbound_renewal) return p.sent ? 'sent' : 'outbound';
    if (renewal) return 'requested';
  }

  function proof() {
    if (expired) return 'exceeded';
    if (deadline) return deadline;
    if (outbound === 'conflict' || response === 'conflict') return 'unconfirmed';
    if (response && response === outbound) return 'matched';
    // A response can report the top-level baseline even when an update was applied.
    const effort = e?.response_effort;
    const echo = effort && (effort === e?.outbound_effort || effort === e?.outbound_update);
    if (outbound && response && !echo && (p?.response || !e?.response_persistent))
      return 'mismatch';
    if (response || e?.response_persistent) return 'reported';
    if (e?.deadline_at) return 'unconfirmed';
    // A concrete response effort and a persistent mode can coexist. Only compare
    // like-for-like fixed levels when the response provided no mode evidence.
    if (
      outbound &&
      !echo &&
      isFixedEffort(effort) &&
      (isFixedEffort(e?.outbound_effort) || isFixedEffort(e?.outbound_update))
    )
      return 'mismatch';
    if (p?.sent && (outbound || p.outbound_renewal)) return 'sent';
    return p ? 'unconfirmed' : 'requested';
  }

  return {
    client,
    outbound,
    response,
    protocol: outbound ?? client ?? response,
    responseMode: !!(
      response ||
      expired ||
      (deadline !== 'previous_deadline' && (deadline || e?.response_persistent))
    ),
    proof: proof(),
    renewal: renewalStatus(),
    issues,
  };
}
