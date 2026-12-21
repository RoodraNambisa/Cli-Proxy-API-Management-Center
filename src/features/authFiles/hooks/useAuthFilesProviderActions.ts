import { credentialChanged } from '../credentialChange';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { authFilesApi, chatGptWebApi, type XaiAuthFileField } from '@/services/api';
import type { AuthFileItem } from '@/types';
import { credentialIdentity } from '@/utils/credentialIdentity';
import {
  getChatGptWebErrorDiagnosticMessages,
  getChatGptWebErrorMessage,
} from '@/utils/chatgptWeb';
import { isXaiProvider, readXaiAuthFileUsingApi, readXaiAuthFileWebsockets } from '../constants';
import { captureAuthFileSnapshotOrder } from '../snapshotOrder';
import { isRetainedCodexAuthFile } from './useAuthFilesSelection';
import type { AuthFileWrites, CurrentFilePage } from './useAuthFilesList';
import type { AuthFilesFeedback } from './useAuthFilesFeedback';

// Lock immediately, including a second click before React renders the busy indicator.
function usePendingFiles(isCurrentScope: () => boolean) {
  const [updating, setUpdating] = useState<Record<string, boolean>>({});
  const pending = useRef(new Set<string>());

  useLayoutEffect(() => {
    if (pending.current.size) {
      pending.current.clear();
      setUpdating({});
    }
  }, [isCurrentScope]);

  const run = useCallback(
    async (name: string, operation: () => Promise<void>) => {
      if (!name || !isCurrentScope() || pending.current.has(name)) return;
      pending.current.add(name);
      setUpdating((current) => ({ ...current, [name]: true }));
      try {
        await operation();
      } finally {
        if (isCurrentScope()) {
          pending.current.delete(name);
          setUpdating((current) => {
            const next = { ...current };
            delete next[name];
            return next;
          });
        }
      }
    },
    [isCurrentScope]
  );

  return { updating, run };
}

type XaiPending = Record<string, Partial<Record<XaiAuthFileField, boolean>>>;

function useXaiFields(
  { loadFiles, setFiles, isCurrentScope, canReportWrite }: AuthFileWrites,
  { t, showNotification, notifyFailure }: AuthFilesFeedback,
  isCurrentSnapshot: () => boolean
) {
  const pending = useRef<XaiPending>({});
  const [xaiFieldsUpdating, setXaiFieldsUpdating] = useState<XaiPending>({});

  useLayoutEffect(() => {
    if (Object.keys(pending.current).length) {
      pending.current = {};
      setXaiFieldsUpdating({});
    }
  }, [isCurrentScope]);

  const handleXaiFieldToggle = useCallback(
    async (item: AuthFileItem, field: XaiAuthFileField, value: boolean) => {
      const provider = String(item.provider ?? item.type ?? '');
      if (!isCurrentScope() || !isCurrentSnapshot() || !isXaiProvider(provider)) return;
      const name = item.name || String(item.id ?? '').trim();
      if (!name || pending.current[name]?.[field]) return;
      const previousValue =
        field === 'using_api' ? readXaiAuthFileUsingApi(item) : readXaiAuthFileWebsockets(item);
      const updateField = (next: boolean) =>
        setFiles((files) =>
          files.map((file) =>
            file.name === item.name
              ? { ...file, [field]: next, ...(field === 'using_api' ? { usingApi: next } : {}) }
              : file
          )
        );

      pending.current = {
        ...pending.current,
        [name]: { ...pending.current[name], [field]: true },
      };
      setXaiFieldsUpdating(pending.current);
      updateField(value);
      try {
        if (item.credential_revision !== undefined)
          await authFilesApi.patchFields(name, { [field]: value }, item.credential_revision);
        else await authFilesApi.patchFields(name, { [field]: value });
      } catch (err) {
        // A newer list may contain a different account under this name.
        if (isCurrentSnapshot() && isCurrentScope()) updateField(previousValue);
        if (canReportWrite()) notifyFailure('notification.update_failed', err);
        return;
      } finally {
        if (isCurrentScope()) {
          const next = { ...pending.current };
          const fields = { ...next[name] };
          delete fields[field];
          if (Object.keys(fields).length) next[name] = fields;
          else delete next[name];
          pending.current = next;
          setXaiFieldsUpdating(next);
        }
      }

      if (!canReportWrite()) return;
      try {
        await loadFiles({ background: true });
      } catch (err: unknown) {
        if (!canReportWrite()) return;
        const errorMessage = err instanceof Error ? err.message : '';
        showNotification(`${t('notification.refresh_failed')}: ${errorMessage}`, 'warning');
      }
      if (!canReportWrite()) return;
      showNotification(
        t('auth_files.xai_field_saved', {
          field: t(`auth_files.${field === 'using_api' ? 'using_api_label' : 'websockets_label'}`),
        }),
        'success'
      );
    },
    [
      canReportWrite,
      isCurrentScope,
      isCurrentSnapshot,
      loadFiles,
      notifyFailure,
      setFiles,
      showNotification,
      t,
    ]
  );
  return { xaiFieldsUpdating, handleXaiFieldToggle };
}

// A list that started before login completed can still contain the old state.
// Share newer reads, but confirm each credential independently. Never cancel a
// user-initiated refresh or submit the login again.
async function reconcileRelogin(
  initial: CurrentFilePage,
  targetPage: () => CurrentFilePage | undefined,
  mergeCurrent: () => boolean
): Promise<boolean> {
  const completed = captureAuthFileSnapshotOrder();
  let requested = false;
  let page = initial.pending ? initial : targetPage();
  while (page) {
    if (page.pending) {
      // The list loader reports its own failure. A matching login response
      // can still update the unchanged row after that read fails.
      if (page.pending !== initial.pending) requested = true;
      await page.pending.catch(() => undefined);
    } else if ((page.order !== undefined && page.order > completed) || mergeCurrent()) {
      return true;
    } else {
      if (requested) return false;
      requested = true;
      await page.loadFiles({ background: true });
    }
    page = targetPage();
  }
  return false;
}

export function useAuthFilesProviderActions(
  writes: AuthFileWrites,
  feedback: AuthFilesFeedback,
  isCurrentSnapshot: () => boolean,
  currentPage: () => CurrentFilePage
) {
  const { isCurrentScope, canReportWrite, setFiles, loadFiles } = writes;
  const { t, showNotification } = feedback;
  const xai = useXaiFields(writes, feedback, isCurrentSnapshot);
  const { updating: chatGptWebReloginUpdating, run: relogin } = usePendingFiles(isCurrentScope);
  const { updating: restoring, run: restore } = usePendingFiles(isCurrentScope);

  const handleChatGptWebRelogin = useCallback(
    async (item: AuthFileItem) => {
      const provider = String(item.provider ?? item.type ?? '')
        .trim()
        .toLowerCase();
      if (provider !== 'chatgpt-web') return;
      const name = item.name || String(item.id ?? '').trim();
      const identity = credentialIdentity(item);
      const targetPage = () => {
        if (!isCurrentScope()) return;
        const page = currentPage();
        const row = page.files.find((file) => file.name === item.name);
        return row && credentialIdentity(row) === identity ? page : undefined;
      };
      if (!targetPage()) return;
      await relogin(name, async () => {
        try {
          const response =
            item.credential_revision === undefined
              ? await chatGptWebApi.relogin(name)
              : await chatGptWebApi.relogin(name, item.credential_revision);
          if (!isCurrentScope()) return;
          const page = currentPage();
          const { auth, warning } = response;
          const sameCredential = !auth || credentialIdentity({ ...item, ...auth }) === identity;
          const mergeCurrent = () => {
            if (!auth || !sameCredential || !isCurrentSnapshot()) return false;
            setFiles((current) =>
              current.map((file) =>
                file.name === item.name && credentialIdentity(file) === identity
                  ? { ...file, ...auth }
                  : file
              )
            );
            return true;
          };
          const done = reconcileRelogin(page, targetPage, mergeCurrent).then((confirmed) => {
            // A failed list read should not hide a server-side cleanup warning.
            if (!targetPage() || (!confirmed && !(warning && sameCredential))) return;
            showNotification(
              warning || t('auth_files.chatgpt_web_relogin_success', { name: item.name }),
              warning ? 'warning' : 'success'
            );
          });
          // A page switch can hide the target while another page is loading.
          if (page.pending && !page.files.length) void done.catch(() => undefined);
          else await done;
        } catch (err: unknown) {
          if (!isCurrentScope()) return;
          if (credentialChanged(err)) {
            showNotification(t('credential_desk.edit_changed'), 'warning');
            return;
          }
          const errorMessage = getChatGptWebErrorMessage(err, t);
          const diagnostics = getChatGptWebErrorDiagnosticMessages(err, t);
          showNotification(
            `${t('auth_files.chatgpt_web_relogin_failed')}: ${[errorMessage, ...diagnostics].join(
              ' · '
            )}`,
            'error'
          );
        }
      });
    },
    [currentPage, isCurrentScope, isCurrentSnapshot, relogin, setFiles, showNotification, t]
  );

  const handleRestore = useCallback(
    async (item: AuthFileItem) => {
      if (!isRetainedCodexAuthFile(item)) return;
      await restore(item.name, async () => {
        try {
          if (item.credential_revision === undefined) await authFilesApi.restoreFile(item.name);
          else await authFilesApi.restoreFile(item.name, item.credential_revision);
          await loadFiles({ background: true });
          if (!canReportWrite()) return;
          showNotification(
            t('auth_files.retained_codex_restore_success', { name: item.name }),
            'success'
          );
        } catch (error) {
          if (!canReportWrite()) return;
          if (credentialChanged(error)) {
            showNotification(t('credential_desk.edit_changed'), 'warning');
            return;
          }
          const message = error instanceof Error ? error.message : '';
          showNotification(t('auth_files.retained_codex_restore_failed', { message }), 'error');
        }
      });
    },
    [canReportWrite, loadFiles, restore, showNotification, t]
  );

  return { ...xai, chatGptWebReloginUpdating, restoring, handleChatGptWebRelogin, handleRestore };
}
