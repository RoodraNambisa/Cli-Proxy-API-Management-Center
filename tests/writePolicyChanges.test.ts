import { expect, it } from 'vitest';
import { parse, parseDocument } from 'yaml';
import { getNextDirtyFields } from '@/features/config/document/dirty';
import { readVisualDocument } from '@/features/config/document/read';
import { writeChatGPTWeb } from '@/features/config/document/writeChatGPTWeb';
import { writeErrorPolicy } from '@/features/config/document/writeErrorPolicy';
import { writeMaintenance } from '@/features/config/document/writeMaintenance';
import type { VisualConfigValues } from '@/types/visualConfig';

function edit(source: string, patch: Partial<VisualConfigValues>, currentYaml = source) {
  const baselineValues = readVisualDocument(source);
  const values = { ...baselineValues, ...patch };
  const doc = parseDocument(currentYaml, { intAsBigInt: true });
  const dirtyFields = getNextDirtyFields(new Set(), patch, values, baselineValues);
  const context = { currentYaml, doc, baselineValues, values, dirtyFields };
  writeChatGPTWeb(context);
  writeMaintenance(context);
  writeErrorPolicy(context);
  return doc.toString();
}

it('does not normalize or backfill any of these groups during an unrelated edit', () => {
  const source = `chatgpt-web:
  autoReloginWorkers: 0 # legacy
  auto-delete-dead-auths: "false"
  auto-delete-dead-priorities: -1
auth-maintenance: { enable: false, delete-status-codes: [] }
disabled-image-generation-tool-action: error
disabled-image-generation-tool-error: { code: "" }
no-cooldown-status-codes: [ 429, 429 ] # preserve
auth-model-exclusions: []
quota-exceeded: {}
ws-auth: false
`;
  const latest = source
    .replace('Workers: 0', 'Workers: 8')
    .replace('enable: false', 'enable: true');
  expect(edit(source, { routingServiceTierPolicy: 'force-fast' }, latest)).toBe(latest);
});

it('changes only the selected legacy capacity and preserves the sibling alias', () => {
  const source = 'chatgpt-web:\n  autoReloginWorkers: 3 # workers\n  autoReloginQueueSize: 0\n';
  expect(edit(source, { chatgptWebAutoReloginWorkers: '8' })).toBe(
    source.replace('autoReloginWorkers: 3', 'auto-relogin-workers: 8')
  );
  expect(parse(edit('port: 1', { chatgptWebAutoDeleteDeadPriorities: ['0', '-1', '0'] }))).toEqual({
    port: 1,
    'chatgpt-web': { 'auto-delete-dead-priorities': [0, -1] },
  });
});

it('does not leave empty parents when the last nested field is cleared', () => {
  const source =
    'port: 1\nchatgpt-web:\n  image-usage:\n    model-profiles: { A: gpt-image-2 }\nauth-maintenance: { scan-interval-seconds: 15 }\n';
  expect(
    parse(
      edit(source, {
        chatgptWebImageUsageModelProfiles: {},
        authMaintenance: { ...readVisualDocument(source).authMaintenance, scanIntervalSeconds: '' },
      })
    )
  ).toEqual({ port: 1 });
});

it('edits maintenance and image error leaves without reapplying stale siblings or defaults', () => {
  const source = `auth-maintenance:
  enable: false # flag
  future: 0
disabled-image-generation-tool-error:
  statusCode: 404
  message: before # note
  code: ""
`;
  const base = readVisualDocument(source);
  const latest = source.replace('statusCode: 404', 'statusCode: 409');
  expect(
    edit(
      source,
      {
        authMaintenance: { ...base.authMaintenance, enable: true },
        disabledImageGenerationToolError: {
          ...base.disabledImageGenerationToolError,
          message: 'after',
        },
      },
      latest
    )
  ).toBe(latest.replace('false', 'true').replace('before', 'after'));
});

it('retains unknown and independently changed scopes, provider rules and comments', () => {
  const source = `model-level-cooling:
  codex: true
  other: false
  future: opaque
oauth-request-scoped-errors:
  codex: []
  other: [{status: 500, match-regexr: [busy], action: stop}] # keep provider
`;
  const before = readVisualDocument(source);
  const latest = source.replace('other: false', 'other: true').replace('busy', 'later');
  const saved = edit(
    source,
    {
      cooldownScopes: { other: false, claude: false },
      oauthRequestScopedErrors: { other: before.oauthRequestScopedErrors.other },
    },
    latest
  );
  expect(parse(saved)['model-level-cooling']).toEqual({
    other: true,
    future: 'opaque',
    claude: false,
  });
  expect(parse(saved)['oauth-request-scoped-errors']).toEqual({
    other: parse(latest)['oauth-request-scoped-errors'].other,
  });
  expect(saved).toContain('# keep provider');
});

it('keeps the rewrite switch and rule list independent', () => {
  expect(parse(edit('port: 1', { responseModelRewrite: { enabled: true, rules: [] } }))).toEqual({
    port: 1,
    'response-model-rewrite': { enabled: true },
  });
  const rule = {
    id: 'new',
    providers: ['codex'],
    authPriorities: [],
    credentialIds: [],
    requestModels: [],
  };
  const patch = { responseModelRewrite: { enabled: false, rules: [rule] } };
  expect(parse(edit('port: 1', patch))['response-model-rewrite']).not.toHaveProperty('enabled');
  const current = 'response-model-rewrite:\n  enabled: true # latest\n  future: 0\n';
  const saved = edit('port: 1', patch, current);
  expect(saved).toContain('enabled: true # latest');
  expect(parse(saved)['response-model-rewrite']).toMatchObject({
    future: 0,
    rules: [{ providers: ['codex'] }],
  });
});
