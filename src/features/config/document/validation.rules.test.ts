import { describe, expect, it } from 'vitest';
import { readVisualDocument } from './read';
import { getVisualConfigValidationErrors } from './validation';

describe('visual validation by field and row', () => {
  it('compares inactive fill-first overrides with saved rows by client ID after reordering', () => {
    const baseline = readVisualDocument(`routing:
  strategy: random
  fill-first-range: 0
  priority-overrides:
    - {priority: 1, fill-first-range: 0}
    - {priority: 2, fill-first-range: -1}
`);
    const [first, second] = baseline.routingPriorityOverrides;
    const draft = { ...baseline, routingPriorityOverrides: [second, first] };
    const unchanged = getVisualConfigValidationErrors(draft, baseline);
    expect(unchanged.routingFillFirstRange).toBeUndefined();
    expect(
      Object.keys(unchanged).filter((key) => key.startsWith('routingPriorityOverrides.'))
    ).toEqual([]);
    draft.routingFillFirstRange = '-1';
    draft.routingPriorityOverrides[0] = { ...second, fillFirstRange: '0' };
    const errors = getVisualConfigValidationErrors(draft, baseline);
    expect(errors.routingFillFirstRange).toBe('positive_integer');
    expect(errors[`routingPriorityOverrides.${second.clientId}.fillFirstRange`]).toBe(
      'positive_integer'
    );
  });

  it('checks inherited limits and marks only the later overlapping subscription', () => {
    const values = readVisualDocument(`routing:
  strategy: fill-first
  fill-first-range: 2
  priority-overrides:
    - priority: 4
      fill-first-per-auth-rpm: 1
      subscription-overrides:
        - {providers: [Codex], plan-types: [ChatGPTPlusPlan], per-auth-request-limit: 1}
        - {providers: [codex], plan-types: [plus], credentials: [sample], per-auth-concurrency: 2}
        - {providers: [codex], plan-types: [plus], per-auth-request-limit: -1}
    - priority: 4
`);
    const [rule, other] = values.routingPriorityOverrides;
    const prefix = `routingPriorityOverrides.${rule.clientId}`;
    const last = `${prefix}.subscriptionOverrides.${rule.subscriptionOverrides[2].clientId}`;
    const errors = getVisualConfigValidationErrors(values);
    expect(
      Object.entries(errors).filter(([key]) => key.startsWith('routingPriorityOverrides.'))
    ).toEqual([
      [`${prefix}.priority`, 'priority_duplicate'],
      [`${prefix}.fillFirstRange`, 'fill_first_controls_conflict'],
      [`${prefix}.fillFirstPerAuthRpm`, 'fill_first_controls_conflict'],
      [`${last}.perAuthRequestLimit`, 'non_negative_integer'],
      [`${last}.planTypes`, 'routing_subscription_overlap'],
      [`routingPriorityOverrides.${other.clientId}.priority`, 'priority_duplicate'],
    ]);
  });

  it('keeps sparse rule paths, explicit valid fields and cross-field errors in display order', () => {
    const values =
      readVisualDocument(`images: {chatgpt-web: {upstream-model: fixed, reasoning-mode: instant}}
fixed-error-cooldowns: [{cooldown-seconds: 0}]
error-response-rewrites: [{status-code: 0, response-status-code: 0}]
non-retryable-errors: [{status-code: 0}]
oauth-request-scoped-errors: {provider: [{status: 429, action: stop}]}
streaming: {keepalive-seconds: 9223372037}
`);
    const fixed = 'fixedErrorCooldowns.' + values.fixedErrorCooldowns[0].clientId;
    const rewrite = 'errorResponseRewrites.' + values.errorResponseRewrites[0].clientId;
    const nonRetry = 'nonRetryableErrors.' + values.nonRetryableErrors[0].clientId;
    const errors = getVisualConfigValidationErrors(values);
    expect(errors).toHaveProperty('port', undefined);
    expect(Object.entries(errors).filter(([, code]) => code)).toEqual([
      ['chatgptWebImageReasoningMode', 'image_instant_requires_auto'],
      [fixed + '.statusCode', 'fixed_error_cooldown_match_required'],
      [fixed + '.messageContains', 'fixed_error_cooldown_match_required'],
      [fixed + '.cooldownSeconds', 'positive_integer'],
      [rewrite + '.statusCode', 'error_response_rewrite_match_required'],
      [rewrite + '.messageContains', 'error_response_rewrite_match_required'],
      [rewrite + '.responseStatusCode', 'error_response_rewrite_result_required'],
      [rewrite + '.responseBody', 'error_response_rewrite_result_required'],
      [nonRetry + '.match', 'non_retryable_error_match_required'],
      ['oauthRequestScopedErrors.provider.0.match', 'request_scoped_error_match_required'],
      ['streaming.keepaliveSeconds', 'integer_range_0_9223372036'],
    ]);
  });
});
