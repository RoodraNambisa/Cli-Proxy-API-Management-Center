import { credentialHints, credentialLabel } from '@/features/authFiles/components/credentialLabels';
import { authFilesApi } from '@/services/api';
import type { AuthFileItem, AuthFilesResponse } from '@/types';
import { normalizeAuthIndex } from '@/utils/usage';
import { isCodexFile, isDisabledAuthFile } from '@/utils/quota/validators';

const SELECTED_AUTH_STORAGE_KEY = 'cli-proxy-codex-analytics-auth-v1';

const getStoredSelectedAuth = (): string => {
  try {
    return localStorage.getItem(SELECTED_AUTH_STORAGE_KEY) || '';
  } catch {
    return '';
  }
};

export const storeSelectedAuth = (value: string) => {
  try {
    if (value) {
      localStorage.setItem(SELECTED_AUTH_STORAGE_KEY, value);
    } else {
      localStorage.removeItem(SELECTED_AUTH_STORAGE_KEY);
    }
  } catch {
    // Ignore unavailable localStorage.
  }
};

export const getAuthFileKey = (file: AuthFileItem): string =>
  normalizeAuthIndex(file.auth_index ?? file.authIndex) || '';

export const codexQuery = {
  provider: 'codex',
  // listPaged sends the source filter only when includeConfig is set.
  source: 'file',
  includeConfig: true,
  enabledOnly: true,
  pageSize: 20,
  page: 1,
} as const;

const availableFiles = (response: AuthFilesResponse) =>
  response.files.filter((file) => isCodexFile(file) && !isDisabledAuthFile(file));

const buildAuthLabel = (file: AuthFileItem) => {
  const name = credentialLabel(file, 'Codex', getAuthFileKey(file));
  const email = file.email?.trim();
  return email && !name.includes(email) ? email + ' · ' + name : name;
};

export async function loadInitialCredentials(linkedIndex: string, signal: AbortSignal) {
  const response = await authFilesApi.listPaged(codexQuery, undefined, signal);
  if (signal.aborted) return null;
  const { files, pagination } = response;
  const nextFiles = availableFiles(response);
  const complete =
    (response.total === undefined || response.total === files.length) &&
    (!pagination?.enabled || (pagination.page === 1 && pagination.total_pages === 1));
  const preferred = linkedIndex || getStoredSelectedAuth();
  const exact = (file: AuthFileItem) => getAuthFileKey(file) === preferred;
  let match = preferred ? nextFiles.find(exact) : undefined;
  if (preferred && !match && !complete && pagination?.enabled) {
    const result = await authFilesApi.listPaged(
      { ...codexQuery, search: preferred },
      undefined,
      signal
    );
    if (signal.aborted) return null;
    match = availableFiles(result).find(exact);
  }
  let allDisabled = complete && !nextFiles.length && files.some(isCodexFile);
  if (pagination?.enabled && response.total === 0) {
    const disabled = await authFilesApi.listPaged(
      { ...codexQuery, enabledOnly: false, disabledOnly: true, pageSize: 1 },
      undefined,
      signal
    );
    if (signal.aborted) return null;
    allDisabled = disabled.files.some((file) => isCodexFile(file) && isDisabledAuthFile(file));
  }
  const first = nextFiles.find((file) => getAuthFileKey(file));
  const selectedFile = (preferred ? match : first) ?? null;
  let errorKey = '';
  if (preferred && !match && (first || linkedIndex)) {
    errorKey = 'codex_analytics.auth_unavailable';
  } else if (nextFiles.length && !first && !match) {
    errorKey = 'codex_analytics.missing_auth_index';
  }
  return { firstPage: response, selectedFile, allDisabled, errorKey };
}

export function buildCredentialOptions(
  response: AuthFilesResponse | undefined,
  selected: AuthFileItem | null,
  search: string,
  remote: boolean
) {
  const files = response ? availableFiles(response).filter((file) => getAuthFileKey(file)) : [];
  const selectedKey = selected ? getAuthFileKey(selected) : '';
  // An off-page selection can have the same name as a search result.
  const choices =
    selected && !files.some((file) => getAuthFileKey(file) === selectedKey)
      ? [...files, selected]
      : files;
  const entries = choices.map((file) => ({
    id: getAuthFileKey(file),
    label: buildAuthLabel(file),
    description: file.routing_alias,
  }));
  const hints = credentialHints(entries);
  const labels = entries.map(({ label }, i) => [label, hints[i]].filter(Boolean).join(' · '));
  const needle = search.toLowerCase();
  const options = files
    .map((file, i) => ({ value: getAuthFileKey(file), label: labels[i] }))
    .filter(
      ({ label, value }, i) =>
        remote ||
        !needle ||
        [label, value, files[i].name].some((text) => text.toLowerCase().includes(needle))
    );
  const selectedLabel = labels[entries.findIndex(({ id }) => id === selectedKey)];
  const matches = remote ? (response?.total ?? options.length) : options.length;
  return { files, options, selectedLabel, selectedKey, matches };
}
