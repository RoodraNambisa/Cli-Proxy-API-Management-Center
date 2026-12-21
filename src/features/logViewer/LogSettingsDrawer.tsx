import { assertNotAborted } from '@/services/api/requestSignal';
import { useContext, useEffect, useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { UNSAFE_DataRouterContext, useBeforeUnload, useNavigate } from 'react-router-dom';
import { DiffModal } from '@/components/config/DiffModal';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { readVisualDocument } from '@/features/config/document/read';
import { overlapsVisualEdits, readConfigDocument } from '@/features/config/document/snapshot';
import {
  parseConfigHead,
  requirePersistedConfig,
  splitConfigStream,
} from '@/configuration/yaml/stream';
import { LoggingSettings } from '@/features/config/sections/LoggingSettings';
import { useLoggingSettingsText } from '@/features/config/sections/LoggingSettingsMessages';
import { hasPendingEdits, useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { useVisualConfig } from '@/hooks/useVisualConfig';
import { apiKeysApi } from '@/services/api/apiKeys';
import { apiClient } from '@/services/api/client';
import { configFileApi } from '@/services/api/configFile';
import { readLogManagementConfig } from '@/services/api/configLogging';
import { ConfigWriteVersion, isConfigConflict } from '@/services/api/configVersion';
import type { LogStatus } from '@/services/api/logs';
import { useConfigStore, useNotificationStore } from '@/stores';
import { startupMutationsBlocked, useStartupStatusStore } from '@/stores/useStartupStatusStore';
import { logErrorStatus } from './logData';
import { useLogMessages } from './logMessages';
import styles from './LogSettingsDrawer.module.scss';

type Props = {
  tab: 'run' | 'capture' | 'files';
  status?: LogStatus | null;
  onSaved: () => void;
  onClose: () => void;
};

type Snapshot = Awaited<ReturnType<typeof readConfigDocument>>;
type Readback = {
  expected: string;
  fields: string[];
  version?: ConfigWriteVersion;
  restart?: boolean;
  unconfirmed?: boolean;
};
type Exit = 'close' | 'full' | 'reload';

function DraftGuard({ skip }: { skip: RefObject<boolean> }) {
  const { t } = useTranslation();
  useUnsavedChangesGuard({
    shouldBlock: () => !skip.current,
    dialog: {
      title: t('common.unsaved_changes_title'),
      message: t('common.unsaved_changes_message'),
      confirmText: t('common.leave'),
      cancelText: t('common.stay'),
    },
  });
  return null;
}

export default function LogSettingsDrawer(props: Props) {
  const {
    busy,
    readback,
    t,
    issue,
    text,
    conflict,
    readOnly,
    invalid,
    router,
    dirty,
    skipGuard,
    review,
    snapshot,
    visualDirty,
    storageDefaults,
    save,
    setReview,
    discard,
    setDiscard,
    exit,
    m,
    blocked,
    prepare,
    visualValues,
    baselineValues,
    setVisualValues,
    visualValidationErrors,
    supported,
    commercialActive,
    status,
  } = useLogSettingsReview(props);

  function warningMessage() {
    if (busy) return '';
    if (readback) return t('yaml_documents.unconfirmed');
    if (issue === 'draft') return text('draft');
    if (conflict) return t('config_management.version_conflict');
    if (issue === 'load') return t('config_management.status_load_failed');
    if (issue === 'save') return t('config_management.status_save_failed');
    if (readOnly) return t('config_management.startup_read_only');
    if (invalid) return t('config_management.visual.validation.validation_blocked');
    return '';
  }
  const warning = warningMessage();

  return (
    <>
      {router && dirty && <DraftGuard skip={skipGuard} />}
      {review && snapshot && !readOnly && !invalid && visualDirty ? (
        <DiffModal
          open
          original={snapshot.yaml}
          modified={review.yaml}
          storagePolicy={storageDefaults}
          loading={busy}
          onConfirm={() => void save()}
          onCancel={() => setReview(undefined)}
        />
      ) : discard ? (
        <Modal
          open
          title={t('common.unsaved_changes_title')}
          onClose={() => setDiscard(undefined)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setDiscard(undefined)}>
                {t('common.stay')}
              </Button>
              <Button variant="danger" onClick={() => exit(discard, true)}>
                {t('channel_unsaved.discard')}
              </Button>
            </>
          }
        >
          {t('common.unsaved_changes_message')}
        </Modal>
      ) : (
        <Modal
          open
          width={728}
          className={styles.drawer}
          title={m('settings')}
          closeDisabled={busy}
          onClose={() => exit('close')}
          footer={
            <>
              <Button
                className={styles.full}
                variant="ghost"
                disabled={busy}
                onClick={() => exit('full')}
              >
                {text('full')}
              </Button>
              <Button variant="secondary" disabled={busy} onClick={() => exit('close')}>
                {t('common.cancel')}
              </Button>
              <Button
                loading={busy}
                disabled={!snapshot || !visualDirty || blocked || invalid}
                onClick={prepare}
              >
                {t('config_management.save')}
              </Button>
            </>
          }
        >
          {warning && (
            <div role="alert" className={styles.message}>
              {warning}
              {readback ? (
                <Button variant="secondary" size="sm" disabled={busy} onClick={() => void save()}>
                  {t('yaml_documents.recheck')}
                </Button>
              ) : (
                (conflict || issue === 'load' || issue === 'draft') && (
                  <Button variant="secondary" size="sm" onClick={() => exit('reload')}>
                    {t('config_management.reload')}
                  </Button>
                )
              )}
            </div>
          )}
          {snapshot ? (
            <LoggingSettings
              values={visualValues}
              baselineValues={baselineValues}
              disabled={busy || blocked}
              onChange={setVisualValues}
              validationErrors={visualValidationErrors}
              logManagementV2Supported={supported}
              commercialActive={commercialActive}
              storageActive={false}
              drawer={{ status }}
            />
          ) : (
            !issue && <span role="status">{t('config_management.status_loading')}</span>
          )}
        </Modal>
      )}
    </>
  );
}

function useLogSettingsReview({ tab, status, onSaved, onClose }: Props) {
  const { t } = useTranslation();
  const text = useLoggingSettingsText();
  const m = useLogMessages();
  const navigate = useNavigate();
  const router = useContext(UNSAFE_DataRouterContext);
  const config = useConfigStore((state) => state.config);
  const notify = useNotificationStore((state) => state.showNotification);
  const readOnly = useStartupStatusStore((state) => startupMutationsBlocked(state.snapshot));
  const [discard, setDiscard] = useState<Exit>();
  const editor = useVisualConfig();
  const {
    snapshot,
    review,
    setReview,
    readback,
    issue,
    setIssue,
    busy,
    skipGuard,
    anotherDraft,
    closeEditor,
    reload,
    commit,
  } = useLogSettingsDocument(editor, onSaved, onClose);
  const {
    visualValues,
    baselineValues,
    storageDefaults,
    visualDirty,
    visualValidationErrors,
    visualHasCodexCustomModelValidationErrors,
    visualHasPayloadValidationErrors,
    setVisualValues,
    applyVisualChangesToYaml,
  } = editor;
  const supported = storageDefaults.logManagementV2Supported;
  // The visual writer excludes unsupported fields. Keep their pending edits protected here.
  const hiddenPolicyDraft =
    !!snapshot &&
    !supported &&
    (visualValues.requestErrorLog !== baselineValues.requestErrorLog ||
      visualValues.requestLogRetentionDays !== baselineValues.requestLogRetentionDays ||
      visualValues.requestLogRetentionMaxTotalSizeMb !==
        baselineValues.requestLogRetentionMaxTotalSizeMb);
  const dirty = !!snapshot && (visualDirty || hiddenPolicyDraft || !!readback || !!review);
  const invalid =
    Object.values(visualValidationErrors).some(Boolean) ||
    visualHasCodexCustomModelValidationErrors ||
    visualHasPayloadValidationErrors;
  const conflict = issue === 'conflict' || hiddenPolicyDraft;
  const blocked = issue === 'draft' || conflict || !!readback || readOnly;
  if (review && !busy && (review.supported !== supported || readOnly || invalid)) {
    setReview(undefined);
    if (review.supported !== supported) setIssue('conflict');
  }
  const commercialActive =
    status?.commercial_mode ??
    config?.commercialModeActive ??
    readLogManagementConfig(config?.raw).commercialModeActive ??
    config?.commercialMode ??
    baselineValues.commercialMode;

  useBeforeUnload((event) => {
    if (!dirty) return;
    event.preventDefault();
    event.returnValue = true;
  });

  useEffect(() => {
    if (!snapshot || review || discard) return;
    const timer = window.setTimeout(() => {
      const selector = tab === 'run' ? '#config-logging-to-file input' : '#config-request-log';
      document.querySelector<HTMLElement>('.' + styles.drawer + ' ' + selector)?.focus();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [snapshot, tab, review, discard]);

  function exit(action: Exit, confirmed = false) {
    if (busy) return;
    if (dirty && !confirmed) {
      setDiscard(action);
      return;
    }
    setDiscard(undefined);
    if (action === 'reload') {
      reload();
      return;
    }
    closeEditor();
    if (action === 'full') void navigate('/config?section=config-logging');
  }

  function prepare() {
    if (busy || !snapshot || blocked || !visualDirty || invalid) return;
    if (anotherDraft()) {
      setIssue('draft');
      return;
    }
    try {
      const next = applyVisualChangesToYaml(snapshot.yaml, { strict: true });
      if (next === snapshot.yaml) {
        notify(t('config_management.diff.no_changes'), 'info');
        return;
      }
      setIssue(undefined);
      setReview({ yaml: next, supported });
    } catch {
      setIssue('save');
    }
  }

  function save() {
    if (
      !readback &&
      (!review || review.supported !== supported || blocked || invalid || !visualDirty)
    )
      return;
    return commit();
  }

  return {
    busy,
    readback,
    t,
    issue,
    text,
    conflict,
    readOnly,
    invalid,
    router,
    dirty,
    skipGuard,
    review,
    snapshot,
    visualDirty,
    storageDefaults,
    save,
    setReview,
    discard,
    setDiscard,
    exit,
    m,
    blocked,
    prepare,
    visualValues,
    baselineValues,
    setVisualValues,
    visualValidationErrors,
    supported,
    commercialActive,
    status,
  };
}

function compareLogReadback(
  latest: Snapshot,
  check: Readback,
  initial: Snapshot,
  storageDefaults: ReturnType<typeof useVisualConfig>['storageDefaults']
) {
  const { expected, fields, version } = check;
  // A read can overtake a timed-out write. Keep rechecking the original snapshot read-only.
  if (
    check.unconfirmed &&
    latest.tag === initial.tag &&
    latest.encoding === initial.encoding &&
    latest.yaml === initial.yaml
  )
    return 'pending';
  if (latest.yaml !== expected) requirePersistedConfig(parseConfigHead(latest.yaml).doc);
  // Without an acknowledgement, a concurrent edit can match just the fields we changed.
  // Require the entire draft, plus a fresh strong validator on versioned servers.
  const mismatch = check.unconfirmed
    ? latest.yaml !== expected ||
      latest.encoding !== initial.encoding ||
      (initial.tag && (!latest.tag || latest.tag === initial.tag))
    : latest.yaml !== expected &&
      (splitConfigStream(latest.yaml).tail !== splitConfigStream(expected).tail ||
        overlapsVisualEdits(
          latest.yaml,
          readVisualDocument(expected, storageDefaults),
          fields,
          storageDefaults
        ));
  return (version && !version.matchesSnapshot(latest.tag)) || mismatch ? 'conflict' : 'confirmed';
}

function useLogSettingsDocument(
  editor: ReturnType<typeof useVisualConfig>,
  onSaved: Props['onSaved'],
  onClose: Props['onClose']
) {
  const { t } = useTranslation();
  const { loadVisualValuesFromYaml, visualDirtyFields, storageDefaults } = editor;
  const notify = useNotificationStore((state) => state.showNotification);
  const [connection] = useState(() => apiClient.captureConnection());
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [revision, setRevision] = useState(0);
  const [review, setReview] = useState<{ yaml: string; supported: boolean }>();
  const [readback, setReadback] = useState<Readback>();
  const [issue, setIssue] = useState<'load' | 'draft' | 'conflict' | 'save'>();
  const [busy, setBusy] = useState(false);
  const lifetime = useRef<AbortController | null>(null);
  const skipGuard = useRef(false);

  // The registry also includes this drawer while it has local changes.
  function anotherDraft() {
    skipGuard.current = true;
    try {
      return hasPendingEdits();
    } finally {
      skipGuard.current = false;
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    const { signal } = controller;
    async function load() {
      if (anotherDraft()) {
        setIssue('draft');
        return;
      }
      try {
        await apiKeysApi.waitForGroupUpdates(signal);
        assertNotAborted(signal);
        const result = await readConfigDocument(connection, signal);
        assertNotAborted(signal);
        if (!loadVisualValuesFromYaml(result.yaml).ok) {
          setIssue('load');
          return;
        }
        setSnapshot(result);
      } catch {
        if (!signal.aborted) setIssue('load');
      }
    }
    void load();
    return () => controller.abort();
  }, [connection, revision, loadVisualValuesFromYaml]);

  function closeEditor() {
    skipGuard.current = true;
    onClose();
  }

  function reload() {
    setIssue(undefined);
    setSnapshot(undefined);
    setRevision((value) => value + 1);
  }

  async function verify(check: Readback, initial: Snapshot, signal: AbortSignal) {
    const latest = await readConfigDocument(connection, signal);
    assertNotAborted(signal);
    const outcome = compareLogReadback(latest, check, initial, storageDefaults);
    if (outcome === 'pending') return;
    if (outcome === 'conflict') {
      setReadback(undefined);
      setIssue('conflict');
      return;
    }
    const store = useConfigStore.getState();
    // Invalidate in-flight reads without clearing the live viewer's connection settings.
    store.clearCache('request-log');
    try {
      await store.fetchConfig(undefined, true);
    } catch {
      if (!signal.aborted) notify(t('notification.refresh_failed'), 'warning');
    }
    if (signal.aborted) return;
    skipGuard.current = true;
    onSaved();
    onClose();
    if (check.restart) notify(t('yaml_documents.restart'), 'warning');
    else notify(t('config_management.save_success'), 'success');
  }

  async function commit() {
    const signal = lifetime.current?.signal;
    if (busy || !snapshot || !signal || signal.aborted) return;
    if (!readback && anotherDraft()) {
      setReview(undefined);
      setIssue('draft');
      return;
    }
    setBusy(true);
    let check = readback;
    let writeStarted = false;
    const version =
      !check && snapshot.tag ? new ConfigWriteVersion(connection, snapshot.tag, signal) : undefined;
    try {
      if (!check && review) {
        const result = await configFileApi.saveConfigYaml(review.yaml, {
          connection,
          signal,
          version,
          encoding: snapshot.encoding,
          previousContent: snapshot.yaml,
          expectedContent: version ? undefined : snapshot.yaml,
          onWriteStart: () => {
            writeStarted = true;
          },
        });
        assertNotAborted(signal);
        check = {
          expected: review.yaml,
          version,
          fields: visualDirtyFields,
          restart: result?.restartRequired,
        };
        setReview(undefined);
        setReadback(check);
      }
      if (check) await verify(check, snapshot, signal);
    } catch (error) {
      if (signal.aborted) return;
      setReview(undefined);
      const status = logErrorStatus(error);
      const invalidReply = (error as { code?: unknown } | null)?.code === 'config_save_unconfirmed';
      const lostReply = writeStarted && (!status || status === 408 || status >= 500);
      if (isConfigConflict(error) || status === 409) {
        setReadback(undefined);
        setIssue('conflict');
      } else if (!check && review && (invalidReply || lostReply)) {
        // Only a received response can advance ConfigWriteVersion past the original ETag.
        setReadback({
          expected: review.yaml,
          fields: visualDirtyFields,
          version: invalidReply ? version : undefined,
          unconfirmed: true,
        });
      } else if (!check) {
        setIssue('save');
      }
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }

  return {
    snapshot,
    review,
    setReview,
    readback,
    issue,
    setIssue,
    busy,
    skipGuard,
    anotherDraft,
    closeEditor,
    reload,
    commit,
  };
}
