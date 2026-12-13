import { describe, expect, it, vi } from 'vitest';
import { configDiffPrivacy } from './configDiffPrivacy';

const display = (source: string, lines: Map<number, string>) =>
  source
    .split('\n')
    .map((line, i) => lines.get(i + 1) ?? line)
    .join('\n');

describe('configuration diff privacy', () => {
  it('masks real credential shapes without hiding ordinary provider settings', () => {
    const input = `remote-management:
  secret-key: "fixture-admin"
  allow-remote: false
api-keys:
  - fixture-direct
  - 'fixture-second' # keep this comment
api-key-groups:
  - api-key: fixture-direct
    name: Engineering
    allowed-priorities: [2, 3]
gemini-api-key:
  - api-key: "fixture-gemini"
    base-url: https://public.example/v1
    models: [{ name: flash, alias: public }]
    headers: {X-Goog-Api-Key: fixture-google, Accept: application/json}
codex-api-key:
  - api-key: fixture-codex
    priority: 3
    headers:
      Authorization: Bearer fixture-bearer
      Cookie: session=fixture-cookie
      x-auth-token: fixture-header
      User-Agent: Console/1
openai-compatibility:
  - name: Example
    api-key-entries:
      - api-key: fixture-compat
        proxy-url: socks5://sample:fixture-p%40ss@local.example:8080
    headers: {Proxy-Authorization: Basic fixture-proxy, X-Trace: visible}
oauth-settings:
  client-secret: fixture-oauth
  client-id: visible-client
ampcode:
  upstream-api-keys:
    - upstream-api-key: fixture-upstream
      api-keys: [fixture-direct, "fixture-list"]
generative-language-api-key: [fixture-legacy]
credentials: {access_token: fixture-access, refreshToken: fixture-refresh, password: fixture-password}
ice-servers:
  - credential: fixture-turn
    urls: [turn:local.example:3344]
`;
    const { original } = configDiffPrivacy(input, '');
    const masked = display(input, original);
    expect(masked).not.toContain('fixture-');
    for (const visible of [
      'allow-remote: false',
      '# keep this comment',
      'Engineering',
      'allowed-priorities: [2, 3]',
      'https://public.example/v1',
      'name: flash, alias: public',
      'Accept: application/json',
      'priority: 3',
      'User-Agent: Console/1',
      'name: Example',
      'socks5://',
      '@local.example:8080',
      'X-Trace: visible',
      'client-id: visible-client',
      'turn:local.example:3344',
    ]) {
      expect(masked).toContain(visible);
    }
    expect(masked.split('\n')).toHaveLength(input.split('\n').length);
  });

  it('compares equal and changed values without exposing fragments or stable hashes', () => {
    const before = 'api-keys: [fixture-first, "fixture-second", fixture-first]';
    const after = 'api-keys: [fixture-first, "fixture-third", fixture-first]';
    const masks = configDiffPrivacy(before, after);
    expect(masks.original.get(1)).toBe('api-keys: [••••[1], ••••[2], ••••[1]]');
    expect(masks.modified.get(1)).toBe('api-keys: [••••[1], ••••[3], ••••[1]]');
    expect(configDiffPrivacy(after, '').original.get(1)).toBe(masks.original.get(1));
  });

  it('protects block and folded scalars, quoted keys, aliases and CRLF positions', () => {
    const yaml = [
      'defaults: &shared fixture-alias',
      '"api-key": *shared',
      'private_key: |-',
      '  fixture-line1',
      '  fixture-line2',
      'headers:',
      '  "X-API-Key": >-',
      '    fixture-fold1',
      '    fixture-fold2',
      '  X-Feature: enabled',
      'token: "fixture-quoted',
      '  fixture-continuation"',
      'debug: true',
    ].join('\r\n');
    const masked = display(yaml, configDiffPrivacy(yaml, '').original);
    expect(masked).not.toContain('fixture-');
    expect(masked.split('\r\n')).toHaveLength(13);
    expect(masked).toContain('X-Feature: enabled');
    expect(masked.endsWith('debug: true')).toBe(true);
  });

  it('follows nested aliases when a public-looking list is also used for API keys', () => {
    const source = `item: &example fixture-shared
list: &shared [*example]
api-keys: *shared
name: example`;
    const masked = display(source, configDiffPrivacy(source, '').original);
    expect(masked).not.toContain('fixture-shared');
    expect(masked).toContain('name: example');
  });

  it('preserves non-secret fields and empty settings', () => {
    const input = `api-keys: []
remote-management: { secret-key: "", access-path: null }
api-key-groups: [{name: team, providers: [codex]}]
max-output-tokens: 2048
prompt-cache-key: use-context
credential-id: key-1
headers: { User-Agent: App, X-Request-ID: track }
proxy-url: https://local.example/proxy?mode=direct
api-key-traffic: true
cookie-pool-mode: shared
auto-cookie: false
tls: {key: ./tls/key.pem}
`;
    expect(configDiffPrivacy(input, input).original.size).toBe(0);
  });

  it('masks URL user info and query secrets while retaining the host and public parameters', () => {
    const source = `proxy-pools:
  - url: http://user:fixture-one@local.example:8080?token=fixture-query&mode=direct
  - url: 'socks5://fixture-user:fixture-p@ss@host.example:9000'
proxy-url: "http://name:fixture-two\\u0040private.example"
`;
    const masked = display(source, configDiffPrivacy(source, '').original);
    expect(masked).not.toContain('fixture-');
    expect(masked).toContain('@local.example:8080?token=');
    expect(masked).toContain('&mode=direct');
    expect(masked).toContain('@host.example:9000');
  });

  it('recognizes sensitive header entries without hiding their labels or other headers', () => {
    const input = `headers:
  - {key: Authorization, value: Bearer fixture-auth}
  - {name: X-Api-Key, value: fixture-key}
  - {name: X-Client, value: dashboard}
  - "Cookie: session=fixture-cookie"
  - "User-Agent: Browser"
proxy-url: username:fixture-password@proxy.example
`;
    const masked = display(input, configDiffPrivacy(input, '').original);
    expect(masked).not.toContain('fixture-');
    expect(masked).toContain('key: Authorization');
    expect(masked).toContain('name: X-Api-Key');
    expect(masked).toContain('X-Client, value: dashboard');
    expect(masked).toContain('User-Agent: Browser');
  });

  it('protects disabled credentials in commented lines while retaining plain comments', () => {
    const input = `# api-keys:
#   - fixture-first
#   - fixture-second
#   - api-key: fixture-third
# api-key: "fixture-quoted"
# Authorization: Bearer fixture-header
# Keep this explanation.
port: 9000 # token: fixture-inline
`;
    const masked = display(input, configDiffPrivacy(input, '').original);
    expect(masked).not.toContain('fixture-');
    expect(masked).toContain('# Keep this explanation.');
    expect(masked).toContain('port: 9000');
  });

  it('keeps disabled list owners through notes, blank lines and nested keys', () => {
    const input = [
      '# api-keys:',
      '#   - fixture-first',
      '# This explains the following item.',
      '#   # account two',
      '#',
      '#   - fixture-second',
      '# labels:',
      '#   - public-label',
      '# gemini-api-key:',
      '#   - api-key: fixture-provider',
      '#     priority: 4',
      '#     headers:',
      '#       X-App-Key: fixture-key',
      '#       User-Agent: Browser',
      '#     models:',
      '#       - name: visible',
      'port: 2000',
    ].join('\r\n');
    const masked = display(input, configDiffPrivacy(input, '').original);
    expect(masked).not.toContain('fixture-');
    expect(masked.split('\r\n')).toHaveLength(input.split('\r\n').length);
    for (const line of [
      'This explains',
      'account two',
      'public-label',
      'priority: 4',
      'User-Agent: Browser',
      'name: visible',
      'port: 2000',
    ]) {
      expect(masked).toContain(line);
    }
  });

  it('protects commented children of live fields and stops at the next section', () => {
    const input = `remote-management:
  # access-path: /fixture-disabled
  allow-remote: false
headers:
  # X-App-Signature: fixture-header
  User-Agent: public
api-keys:
  - fixture-live
  # - fixture-suspended
labels:
  # - display-label
# notes for the next line
port: 9000 # access-path: /fixture-inline
`;
    const masked = display(input, configDiffPrivacy(input, '').original);
    expect(masked).not.toContain('fixture-');
    expect(masked).toContain('# - display-label');
    expect(masked).toContain('# notes for the next line');
    expect(masked).toContain('User-Agent: public');
    expect(masked).toContain('port: 9000');
  });

  it.each(['|-', '>+', '|2-', '>'])(
    'masks all disabled %s scalar content, even YAML-shaped text',
    (style) => {
      const input = [
        '# client-secret: ' + style,
        '#   fixture-first',
        '#',
        '#   label: fixture-second',
        '#   - fixture-third',
        '#   # fixture-fourth',
        '# client-id: visible',
        'debug: true',
      ].join('\n');
      const masked = display(input, configDiffPrivacy(input, '').original);
      expect(masked).not.toContain('fixture-');
      expect(masked).toContain('# client-id: visible');
      expect(masked).toContain('debug: true');
    }
  );

  it('masks quoted continuations, header pairs and inline structures in comments', () => {
    const input = [
      '# client-secret: "fixture-start',
      '#   fixture-end"',
      '# remote-management: {access-path: /fixture-route, allow-remote: false}',
      '# headers:',
      '#   - name: X-App-Signature',
      '#     value: fixture-secret',
      '#   - {key: X-Custom-Key, value: fixture-another}',
      '# headers: {X-Client-Auth: fixture-inline}',
      '# A public description.',
      'port: 1000',
    ].join('\n');
    const masked = display(input, configDiffPrivacy(input, '').original);
    expect(masked).not.toContain('fixture-');
    expect(masked).toContain('# A public description.');
    expect(masked).toContain('port: 1000');
  });

  it('does not let a note with a colon reclassify the rest of a disabled key list', () => {
    const input = [
      '# api-keys:',
      '#   - fixture-first',
      '# Note: kept for later',
      '',
      '#   - fixture-second',
      '#   # More detail: public',
      '#   # Next:',
      '#   - fixture-third',
      'labels:',
      '  # - normal-label',
      'port: 9000',
    ].join('\n');
    const masked = display(input, configDiffPrivacy(input, '').original);
    expect(masked).not.toContain('fixture-');
    expect(masked).toContain('# Note: kept for later');
    expect(masked).toContain('#   # More detail: public');
    expect(masked).toContain('normal-label');
  });

  it('protects ambiguous continuations while keeping adjacent settings readable', () => {
    const input = [
      '# client-secret: |',
      '# fixture-no-indent',
      '# client-id: visible',
      '# password:',
      '#   fixture-plain',
      '#   # access-path: /fixture-path',
      '# example: {headers: {X-Auth: fixture-nested}}',
      'port: 9000',
    ].join('\n');
    const masked = display(input, configDiffPrivacy(input, '').original);
    expect(masked).not.toContain('fixture-');
    expect(masked).toContain('client-id: visible');
    expect(masked).toContain('port: 9000');
  });

  it('fails closed without logging invalid input', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const source = 'api-keys: ["fixture-unclosed\nref: fixture-next';
    expect(display(source, configDiffPrivacy(source, '').original)).not.toContain('fixture-');
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });
});

describe('multi-document diff privacy', () => {
  it('keeps context and offsets when aliases are reused across document boundaries', () => {
    const source = [
      '\uFEFF---',
      'item: &item fixture-a',
      'api-keys: [*item]',
      'note: |',
      '  ---',
      '  public example',
      '... # secret-key: fixture-end',
      '# api-key: fixture-disabled',
      '%YAML 1.2',
      '--- # next',
      'item: &item fixture-b',
      'keyKind: &kind X-Example-Key',
      'headers: [{name: *kind, value: *item}]',
      'credentials: {token: fixture-token}',
      'metadata: &defaults {access-path: /fixture-access, enabled: false}',
      'remote-management: {<<: *defaults}',
      '... # keep end',
      '---',
      'item: &item public-item',
      'name: *item',
      'base: &h {X-Example-Signature: fixture-signature, Accept: text/plain}',
      'headers: {<<: *h}',
      'secret-key: |+',
      '  fixture-last',
      '  ---',
      '',
    ].join('\r\n');
    const after = source.replace('fixture-token', 'fixture-updated');
    const masks = configDiffPrivacy(source, after);
    for (const masked of [display(source, masks.original), display(after, masks.modified)]) {
      expect(masked).not.toContain('fixture-');
      expect(masked).toContain('public-item');
      expect(masked).toContain('public example');
      expect(masked).toContain('Accept: text/plain');
      expect(masked).toContain('enabled: false');
      expect(masked.split('\r\n')).toHaveLength(source.split('\r\n').length);
      expect(masked).toContain('%YAML 1.2\r\n--- # next');
    }
    expect(masks.original.get(14)).not.toBe(masks.modified.get(14));
  });

  it.each(['\r', '\u0085', '\u2028', '\u2029'])(
    'protects values and disabled fields separated by %j',
    (eol) => {
      const source = [
        'name: public',
        '---',
        '# password: fixture-comment',
        'api-key: fixture-live',
        '...',
      ].join(eol);
      const masked = display(source, configDiffPrivacy(source, '').original);
      expect(masked).not.toContain('fixture-');
      expect(masked).toContain('name: public');
      expect(masked.split(eol)).toHaveLength(5);
    }
  );

  it.each([
    'secret-key: [fixture-invalid',
    'unknown: *from-first',
    'value: &loop [*loop]',
    'key: fixture-ambiguous\nkey: repeated',
    '...\n%YAML 1.2',
  ])('masks even unclassified values on an invalid side containing %j', (invalid) => {
    const source = 'unknown: &from-first fixture-unknown\n---\n' + invalid;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const masks = configDiffPrivacy(source, 'port: 8123\n---\napi-key: fixture-next');
    expect(display(source, masks.original)).not.toContain('fixture-');
    expect(masks.modified.has(1)).toBe(false);
    expect(masks.modified.get(3)).not.toContain('fixture-next');
    expect(warn).not.toHaveBeenCalled();
  });
});
