import {
  readImageUsageMode,
  readImageUsageModelProfiles,
} from '@/domain/chatgptWeb/imageUsageProfiles';
import { readTLSTrustAnchors } from '@/domain/chatgptWeb/tlsTrustAnchors';
import { DEFAULT_VISUAL_VALUES } from '@/configuration/visualDefaults';
import { asRecord, parseBooleanValue, parseIntegerStringList } from './yaml';

export function readChatGPTWeb(chatgptWeb: Record<string, unknown> | null) {
  const chatgptWebAutoDeleteDeadPrioritiesRaw =
    chatgptWeb && Object.prototype.hasOwnProperty.call(chatgptWeb, 'auto-delete-dead-priorities')
      ? chatgptWeb['auto-delete-dead-priorities']
      : chatgptWeb?.autoDeleteDeadPriorities;
  return {
    chatgptWebAutoRelogin: Boolean(chatgptWeb?.['auto-relogin'] ?? chatgptWeb?.autoRelogin),
    chatgptWebAutoReloginWorkers: String(
      chatgptWeb?.['auto-relogin-workers'] ??
        chatgptWeb?.autoReloginWorkers ??
        DEFAULT_VISUAL_VALUES.chatgptWebAutoReloginWorkers
    ),
    chatgptWebAutoReloginQueueSize: String(
      chatgptWeb?.['auto-relogin-queue-size'] ??
        chatgptWeb?.autoReloginQueueSize ??
        DEFAULT_VISUAL_VALUES.chatgptWebAutoReloginQueueSize
    ),
    chatgptWebManualReloginConcurrency: String(
      chatgptWeb?.['manual-relogin-concurrency'] ??
        chatgptWeb?.manualReloginConcurrency ??
        DEFAULT_VISUAL_VALUES.chatgptWebManualReloginConcurrency
    ),
    chatgptWebApi798AutoLoginEnabled: Boolean(
      chatgptWeb?.['api798-auto-login-enabled'] ?? chatgptWeb?.api798AutoLoginEnabled
    ),
    chatgptWebSessionCookieRefreshOnTokenFailure: Boolean(
      chatgptWeb?.['session-cookie-refresh-on-token-failure'] ??
      chatgptWeb?.sessionCookieRefreshOnTokenFailure
    ),
    chatgptWebTLSTrustAnchorsEnabled: readTLSTrustAnchors(
      chatgptWeb?.['tls-trust-anchors-enabled']
    ),
    chatgptWebForceSessionRefreshOnImport:
      (chatgptWeb?.['force-session-refresh-on-import'] ??
        chatgptWeb?.forceSessionRefreshOnImport) !== false,
    chatgptWebAutoDeleteDeadAuths: parseBooleanValue(
      chatgptWeb?.['auto-delete-dead-auths'] ?? chatgptWeb?.autoDeleteDeadAuths
    ),
    chatgptWebInvalidPasskeyResponseAsDead: parseBooleanValue(
      chatgptWeb?.['invalid-passkey-response-as-dead'] ?? chatgptWeb?.invalidPasskeyResponseAsDead
    ),
    chatgptWebAutoDeleteDeadPriorities: parseIntegerStringList(
      chatgptWebAutoDeleteDeadPrioritiesRaw
    ),
  };
}

export function readImageUsage(chatgptWeb: Record<string, unknown> | null) {
  const usage = asRecord(chatgptWeb?.['image-usage']);
  return {
    chatgptWebImageUsageProfile: readImageUsageMode(usage?.['estimation-profile']),
    chatgptWebImageUsageModelProfiles: readImageUsageModelProfiles(usage?.['model-profiles']),
  };
}
