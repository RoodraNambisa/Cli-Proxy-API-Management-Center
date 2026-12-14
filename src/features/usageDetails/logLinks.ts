import { shouldShowLogsNavigation } from '@/components/layout/navigation';
import { validCredential, validRequestId } from '@/features/requestCapture/settings';
import { useAuthStore } from '@/stores/useAuthStore';
import { useConfigStore } from '@/stores/useConfigStore';
import { normalizeAuthIndex, type UsageDetail } from '@/utils/usage';

export function useLogLinkPermissions() {
  const connected = useAuthStore(
    (state) =>
      state.isAuthenticated && state.connectionStatus === 'connected' && !state.serverIdMismatch
  );
  const allowed = useConfigStore(({ config }) => shouldShowLogsNavigation(config));
  const supported = useConfigStore(
    ({ config }) => config?.raw?.['request-capture-supported'] === true
  );
  const files = connected && allowed;
  return { files, capture: files && supported };
}

// Model and credential links open capture only.
export function useLogLinksEnabled() {
  return useLogLinkPermissions().capture;
}

// Only public references belong in a route. Ignore placeholders and key-like values
// even if an older record supplied them in an otherwise valid field.
const privateValue =
  /(?:^|[/:])(?:[srp]k[-_]|AIza|hf_|gh[pousr]_|bearer[._-]|eyJ[^.]*\.|(?:api[-_]?key|token|sha256):)|\.json$|^[a-f0-9]{64}$/i;

function linkable(value: string) {
  return /[\p{L}\p{N}]/u.test(value) && !privateValue.test(value);
}

function credentialIndex(value: unknown) {
  const index = normalizeAuthIndex(value);
  return index && validCredential(index) && linkable(index) ? index : undefined;
}

function captureModel(value?: string) {
  const model = value?.trim();
  if (!model || model.length > 256 || !linkable(model)) return;
  // One client model, never a list, URL, account name or query.
  if (/^[\p{L}\p{N}._:+()/~-]+$/u.test(model) && !model.includes('://')) return model;
}

export function credentialCapturePath(value: string | null) {
  const authIndex = credentialIndex(value);
  if (authIndex) return '/logs?' + new URLSearchParams({ tab: 'capture', auth_index: authIndex });
}

export function modelCapturePath(value: string) {
  const model = captureModel(value);
  if (model) return '/logs?' + new URLSearchParams({ tab: 'capture', model });
}

export function requestLogPaths(
  record: Pick<UsageDetail, 'request_id' | 'auth_index' | '__modelName'>
) {
  const id = record.request_id?.trim();
  if (!id || !validRequestId(id) || !linkable(id)) return;
  const capture = new URLSearchParams({ tab: 'capture', request_id: id });
  const authIndex = credentialIndex(record.auth_index);
  const model = captureModel(record.__modelName);
  if (authIndex) capture.set('auth_index', authIndex);
  if (model) capture.set('model', model);
  return {
    capture: '/logs?' + capture,
    files: '/logs?' + new URLSearchParams({ tab: 'files', request_id: id }),
  };
}
