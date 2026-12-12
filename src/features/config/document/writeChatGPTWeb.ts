import { isAlias, isMap, isScalar } from 'yaml';
import { aliasKey } from '@/features/chatgptWeb/imageOutputFormats';
import {
  deleteIfMapEmpty,
  ensureMapInDoc,
  parseIntegerString,
  setIntFromStringInDoc,
} from './yaml';
import type { WriteContext } from './writeContext';

// Rename in place so the edited key keeps its position and comments.
function canonicalize(map: unknown, key: string, legacy: string) {
  if (!isMap(map) || !map.has(legacy)) return;
  if (map.has(key)) {
    map.delete(legacy);
    return;
  }
  const pair = map.items.find((item) => isScalar(item.key) && item.key.value === legacy);
  if (isScalar(pair?.key)) pair.key.value = key;
}

export function writeChatGPTWeb({ doc, values, baselineValues, dirtyFields }: WriteContext) {
  const root = 'chatgpt-web';
  const prepare = (path: string[]) => {
    const node = doc.getIn(path, true);
    if (isAlias(node)) {
      const source = node.resolve(doc);
      if (isMap(source)) {
        const copy = source.clone();
        delete copy.anchor;
        doc.setIn(path, copy);
      }
    }
    ensureMapInDoc(doc, path);
  };
  const path = (key: string, legacy?: string) => {
    if (!doc.has(root)) canonicalize(doc.contents, root, 'chatgptWeb');
    prepare([root]);
    if (legacy) canonicalize(doc.get(root, true), key, legacy);
    return [root, key];
  };

  if (dirtyFields.has('chatgptWebImageUsageProfile')) {
    const usage = path('image-usage');
    prepare(usage);
    doc.setIn([...usage, 'estimation-profile'], values.chatgptWebImageUsageProfile);
  }
  if (dirtyFields.has('chatgptWebImageUsageModelProfiles')) {
    const usage = path('image-usage');
    const profiles = [...usage, 'model-profiles'];
    const before = baselineValues.chatgptWebImageUsageModelProfiles;
    const after = values.chatgptWebImageUsageModelProfiles;
    prepare(usage);
    prepare(profiles);
    const node = doc.getIn(profiles, true);
    const keys = new Map<string, string>();
    if (isMap(node)) {
      for (const { key } of node.items) keys.set(aliasKey(String(key)), String(key));
      for (const model of Object.keys(before)) {
        if (!Object.prototype.hasOwnProperty.call(after, model))
          node.delete(keys.get(model) ?? model);
      }
    }
    for (const [model, profile] of Object.entries(after)) {
      if (before[model] === profile) continue;
      doc.setIn([...profiles, keys.get(model) ?? model], profile);
    }
    deleteIfMapEmpty(doc, profiles);
    deleteIfMapEmpty(doc, usage);
    deleteIfMapEmpty(doc, [root]);
  }

  if (dirtyFields.has('chatgptWebTLSTrustAnchorsEnabled'))
    doc.setIn(path('tls-trust-anchors-enabled'), values.chatgptWebTLSTrustAnchorsEnabled);
  if (dirtyFields.has('chatgptWebAutoRelogin'))
    doc.setIn(path('auto-relogin', 'autoRelogin'), values.chatgptWebAutoRelogin);

  const capacity = (key: string, legacy: string, value: string) => {
    if (value.trim() && parseIntegerString(value) === null) return;
    setIntFromStringInDoc(doc, path(key, legacy), value);
    deleteIfMapEmpty(doc, [root]);
  };
  if (dirtyFields.has('chatgptWebAutoReloginWorkers'))
    capacity('auto-relogin-workers', 'autoReloginWorkers', values.chatgptWebAutoReloginWorkers);
  if (dirtyFields.has('chatgptWebAutoReloginQueueSize'))
    capacity(
      'auto-relogin-queue-size',
      'autoReloginQueueSize',
      values.chatgptWebAutoReloginQueueSize
    );
  if (dirtyFields.has('chatgptWebManualReloginConcurrency'))
    capacity(
      'manual-relogin-concurrency',
      'manualReloginConcurrency',
      values.chatgptWebManualReloginConcurrency
    );
  if (dirtyFields.has('chatgptWebApi798AutoLoginEnabled'))
    doc.setIn(
      path('api798-auto-login-enabled', 'api798AutoLoginEnabled'),
      values.chatgptWebApi798AutoLoginEnabled
    );
  if (dirtyFields.has('chatgptWebSessionCookieRefreshOnTokenFailure'))
    doc.setIn(
      path('session-cookie-refresh-on-token-failure', 'sessionCookieRefreshOnTokenFailure'),
      values.chatgptWebSessionCookieRefreshOnTokenFailure
    );
  if (dirtyFields.has('chatgptWebForceSessionRefreshOnImport'))
    doc.setIn(
      path('force-session-refresh-on-import', 'forceSessionRefreshOnImport'),
      values.chatgptWebForceSessionRefreshOnImport
    );
  if (dirtyFields.has('chatgptWebInvalidPasskeyResponseAsDead'))
    doc.setIn(
      path('invalid-passkey-response-as-dead', 'invalidPasskeyResponseAsDead'),
      values.chatgptWebInvalidPasskeyResponseAsDead
    );

  const toggle = dirtyFields.has('chatgptWebAutoDeleteDeadAuths');
  const priorities = dirtyFields.has('chatgptWebAutoDeleteDeadPriorities');
  const enabledKey = 'auto-delete-dead-auths';
  const prioritiesKey = 'auto-delete-dead-priorities';
  if (toggle || priorities) {
    // Invalid priorities must never turn a scoped cleanup into an unrestricted one.
    const parsed = values.chatgptWebAutoDeleteDeadPriorities.map(parseIntegerString);
    if (!parsed.every((value): value is number => value !== null)) return;
    // Migrate a legacy string boolean together with its scope. In particular
    // the string "false" must remain disabled when the priority list changes.
    const legacyEnabled = doc.getIn([root, enabledKey]) ?? doc.getIn([root, 'autoDeleteDeadAuths']);
    if (toggle || typeof legacyEnabled === 'string')
      doc.setIn(path(enabledKey, 'autoDeleteDeadAuths'), values.chatgptWebAutoDeleteDeadAuths);
    const previousPriorities =
      doc.getIn([root, prioritiesKey]) ?? doc.getIn([root, 'autoDeleteDeadPriorities']);
    if (
      priorities ||
      typeof previousPriorities === 'string' ||
      typeof previousPriorities === 'number' ||
      typeof previousPriorities === 'bigint'
    )
      doc.setIn(path(prioritiesKey, 'autoDeleteDeadPriorities'), [...new Set(parsed)]);
  }
}
