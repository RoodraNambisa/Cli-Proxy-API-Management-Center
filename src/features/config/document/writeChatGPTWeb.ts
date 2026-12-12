import { type YAMLMap } from 'yaml';
import { DEFAULT_VISUAL_VALUES } from '@/types/visualConfig';
import {
  docHas,
  ensureMapInDoc,
  deleteIfMapEmpty,
  setBooleanInDoc,
  setIntFromStringInDoc,
  parseIntegerString,
} from '@/features/config/document/yaml';
import { type WriteContext } from '@/features/config/document/writeContext';

export function writeChatGPTWeb({ doc, values, dirtyFields }: WriteContext) {
  if (dirtyFields.has('chatgptWebImageUsageProfile')) {
    ensureMapInDoc(doc, ['chatgpt-web', 'image-usage']);
    doc.setIn(
      ['chatgpt-web', 'image-usage', 'estimation-profile'],
      values.chatgptWebImageUsageProfile
    );
  }
  if (dirtyFields.has('chatgptWebImageUsageModelProfiles')) {
    const path = ['chatgpt-web', 'image-usage', 'model-profiles'];
    const profiles = values.chatgptWebImageUsageModelProfiles;
    if (!Object.keys(profiles).length) doc.deleteIn(path);
    else {
      ensureMapInDoc(doc, path);
      const previous = doc.getIn(path) as YAMLMap;
      for (const entry of [...previous.items]) {
        if (!Object.prototype.hasOwnProperty.call(profiles, String(entry.key)))
          doc.deleteIn([...path, String(entry.key)]);
      }
      for (const [model, profile] of Object.entries(profiles)) {
        if (doc.getIn([...path, model]) !== profile) doc.setIn([...path, model], profile);
      }
    }
  }
  if (dirtyFields.has('chatgptWebTLSTrustAnchorsEnabled')) {
    ensureMapInDoc(doc, ['chatgpt-web']);
    doc.setIn(
      ['chatgpt-web', 'tls-trust-anchors-enabled'],
      values.chatgptWebTLSTrustAnchorsEnabled
    );
  }
  if (
    docHas(doc, ['chatgpt-web']) ||
    values.chatgptWebAutoRelogin ||
    values.chatgptWebAutoReloginWorkers !== DEFAULT_VISUAL_VALUES.chatgptWebAutoReloginWorkers ||
    values.chatgptWebAutoReloginQueueSize !==
      DEFAULT_VISUAL_VALUES.chatgptWebAutoReloginQueueSize ||
    values.chatgptWebManualReloginConcurrency !==
      DEFAULT_VISUAL_VALUES.chatgptWebManualReloginConcurrency ||
    values.chatgptWebApi798AutoLoginEnabled ||
    values.chatgptWebSessionCookieRefreshOnTokenFailure ||
    !values.chatgptWebForceSessionRefreshOnImport ||
    values.chatgptWebAutoDeleteDeadAuths ||
    values.chatgptWebInvalidPasskeyResponseAsDead ||
    values.chatgptWebAutoDeleteDeadPriorities.length > 0
  ) {
    ensureMapInDoc(doc, ['chatgpt-web']);
    doc.setIn(['chatgpt-web', 'auto-relogin'], values.chatgptWebAutoRelogin);
    if (
      docHas(doc, ['chatgpt-web', 'auto-relogin-workers']) ||
      docHas(doc, ['chatgpt-web', 'autoReloginWorkers']) ||
      values.chatgptWebAutoReloginWorkers !== DEFAULT_VISUAL_VALUES.chatgptWebAutoReloginWorkers
    ) {
      setIntFromStringInDoc(
        doc,
        ['chatgpt-web', 'auto-relogin-workers'],
        values.chatgptWebAutoReloginWorkers
      );
    }
    if (
      docHas(doc, ['chatgpt-web', 'auto-relogin-queue-size']) ||
      docHas(doc, ['chatgpt-web', 'autoReloginQueueSize']) ||
      values.chatgptWebAutoReloginQueueSize !== DEFAULT_VISUAL_VALUES.chatgptWebAutoReloginQueueSize
    ) {
      setIntFromStringInDoc(
        doc,
        ['chatgpt-web', 'auto-relogin-queue-size'],
        values.chatgptWebAutoReloginQueueSize
      );
    }
    if (
      docHas(doc, ['chatgpt-web', 'manual-relogin-concurrency']) ||
      docHas(doc, ['chatgpt-web', 'manualReloginConcurrency']) ||
      values.chatgptWebManualReloginConcurrency !==
        DEFAULT_VISUAL_VALUES.chatgptWebManualReloginConcurrency
    ) {
      setIntFromStringInDoc(
        doc,
        ['chatgpt-web', 'manual-relogin-concurrency'],
        values.chatgptWebManualReloginConcurrency
      );
    }
    for (const legacyKey of [
      'autoReloginWorkers',
      'autoReloginQueueSize',
      'manualReloginConcurrency',
    ]) {
      if (docHas(doc, ['chatgpt-web', legacyKey])) {
        doc.deleteIn(['chatgpt-web', legacyKey]);
      }
    }
    if (
      docHas(doc, ['chatgpt-web', 'api798-auto-login-enabled']) ||
      values.chatgptWebApi798AutoLoginEnabled
    ) {
      doc.setIn(
        ['chatgpt-web', 'api798-auto-login-enabled'],
        values.chatgptWebApi798AutoLoginEnabled
      );
    }
    setBooleanInDoc(
      doc,
      ['chatgpt-web', 'session-cookie-refresh-on-token-failure'],
      values.chatgptWebSessionCookieRefreshOnTokenFailure
    );
    if (
      docHas(doc, ['chatgpt-web', 'force-session-refresh-on-import']) ||
      !values.chatgptWebForceSessionRefreshOnImport
    ) {
      doc.setIn(
        ['chatgpt-web', 'force-session-refresh-on-import'],
        values.chatgptWebForceSessionRefreshOnImport
      );
    }
    const autoDeleteConfigured =
      docHas(doc, ['chatgpt-web', 'auto-delete-dead-auths']) ||
      docHas(doc, ['chatgpt-web', 'auto-delete-dead-priorities']) ||
      values.chatgptWebAutoDeleteDeadAuths ||
      values.chatgptWebAutoDeleteDeadPriorities.length > 0;
    if (autoDeleteConfigured) {
      const parsedPriorities = values.chatgptWebAutoDeleteDeadPriorities.map(parseIntegerString);
      if (parsedPriorities.every((priority): priority is number => priority !== null)) {
        doc.setIn(['chatgpt-web', 'auto-delete-dead-auths'], values.chatgptWebAutoDeleteDeadAuths);
        doc.setIn(
          ['chatgpt-web', 'auto-delete-dead-priorities'],
          Array.from(new Set(parsedPriorities))
        );
      }
    }
    if (
      docHas(doc, ['chatgpt-web', 'invalid-passkey-response-as-dead']) ||
      values.chatgptWebInvalidPasskeyResponseAsDead
    ) {
      doc.setIn(
        ['chatgpt-web', 'invalid-passkey-response-as-dead'],
        values.chatgptWebInvalidPasskeyResponseAsDead
      );
    }
    deleteIfMapEmpty(doc, ['chatgpt-web']);
  }
}
