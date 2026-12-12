export const AUTH_FILES_SORT_MODES = ['default', 'az', 'priority', 'fill-order'] as const;

export type AuthFilesSortMode = (typeof AUTH_FILES_SORT_MODES)[number];

export type CredentialView = 'list' | 'regular' | 'compact';

export type AuthFilesUiState = {
  view?: CredentialView;
  listPageSize?: number;
  filter?: string;
  source?: 'all' | 'file' | 'api';
  planFilter?: string;
  priorityFilter?: string;
  recoveryFilter?: string;
  problemOnly?: boolean;
  enabledOnly?: boolean;
  disabledOnly?: boolean;
  compactMode?: boolean;
  search?: string;
  page?: number;
  pageSize?: number;
  regularPageSize?: number;
  compactPageSize?: number;
  sortMode?: AuthFilesSortMode;
};

const AUTH_FILES_UI_STATE_KEY = 'authFilesPage.uiState';
const AUTH_FILES_COMPACT_MODE_KEY = 'authFilesPage.compactMode';
const AUTH_FILES_SORT_MODE_SET = new Set<AuthFilesSortMode>(AUTH_FILES_SORT_MODES);

export const isAuthFilesSortMode = (value: unknown): value is AuthFilesSortMode =>
  typeof value === 'string' && AUTH_FILES_SORT_MODE_SET.has(value as AuthFilesSortMode);

const readAuthFilesUiStateFromStorage = (
  storage: Pick<Storage, 'getItem'> | null | undefined
): AuthFilesUiState | null => {
  if (!storage) return null;
  const raw = storage.getItem(AUTH_FILES_UI_STATE_KEY);
  if (!raw) return null;
  const parsed = JSON.parse(raw) as AuthFilesUiState;
  return parsed && typeof parsed === 'object' ? parsed : null;
};

export const readAuthFilesUiState = (): AuthFilesUiState | null => {
  if (typeof window === 'undefined') return null;
  try {
    return (
      readAuthFilesUiStateFromStorage(window.localStorage) ??
      readAuthFilesUiStateFromStorage(window.sessionStorage)
    );
  } catch {
    return null;
  }
};

export const writeAuthFilesUiState = (state: AuthFilesUiState) => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(AUTH_FILES_UI_STATE_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
  try {
    window.sessionStorage.removeItem(AUTH_FILES_UI_STATE_KEY);
  } catch {
    // ignore
  }
};

export const readPersistedAuthFilesCompactMode = (): boolean | null => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(AUTH_FILES_COMPACT_MODE_KEY);
    if (raw === null) return null;
    return JSON.parse(raw) === true;
  } catch {
    return null;
  }
};

export const writePersistedAuthFilesCompactMode = (compactMode: boolean) => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(AUTH_FILES_COMPACT_MODE_KEY, JSON.stringify(compactMode));
  } catch {
    // ignore
  }
};

// Keep a short, tab-local history so a new deep link never inherits a previous visit's filters.
const VISITS_KEY = 'authFilesPage.visits';

function readVisits(): Record<string, AuthFilesUiState> {
  try {
    const visits = JSON.parse(window.sessionStorage.getItem(VISITS_KEY) || '{}');
    if (visits && typeof visits === 'object' && !Array.isArray(visits)) return visits;
  } catch {
    // Storage may be unavailable.
  }
  return {};
}

export function readAuthFilesVisit(key: string): AuthFilesUiState | undefined {
  return readVisits()[key];
}

export function writeAuthFilesVisit(key: string, state: AuthFilesUiState) {
  try {
    const visits = readVisits();
    delete visits[key];
    const recent = Object.entries(visits).slice(-9);
    window.sessionStorage.setItem(
      VISITS_KEY,
      JSON.stringify({ ...Object.fromEntries(recent), [key]: state })
    );
  } catch {
    // History restoration is optional when session storage is unavailable.
  }
}
