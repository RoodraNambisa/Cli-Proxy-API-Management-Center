import { useState } from 'react';
import type { TFunction } from 'i18next';
import { Button } from '@/components/ui/Button';
import type { AuthFileItem } from '@/types';
import { credentialIdentity } from '@/utils/credentialIdentity';
import { codexTarget } from '@/domain/credentials/codexRenewal';
import { captureAuthFileSnapshotOrder } from '../snapshotOrder';
import { CodexReauthorizationDialog } from '../components/CodexReauthorizationDialog';
import type { CodexRenewalActions } from '../components/CodexRenewal';
import type { UseAuthFilesDataResult } from '../hooks/useAuthFilesData';
import type { DeskSession } from './useDeskSession';
import styles from '@/styles/views/AuthFilesPage.module.scss';

type RenewalCheck = {
  scope: string;
  order: number;
  names: Set<string>;
  retryFailed?: boolean;
};

type RenewalData = Pick<
  UseAuthFilesDataResult,
  'files' | 'filesSnapshotOrder' | 'loading' | 'error' | 'deleting' | 'statusUpdating' | 'loadFiles'
>;

// A saved-but-verifying response may already have replaced the opening list.
// Only a request started after the latest OAuth update confirms that update.
function unconfirmed(check: RenewalCheck | undefined, scope: string, snapshot: number) {
  return check?.scope === scope && check.order >= snapshot ? check.names : undefined;
}

export function useCredentialRenewal(
  { connectionGenerationKey, isCurrentLayer, serverIdMismatch, disableControls }: DeskSession,
  { files, filesSnapshotOrder, loading, error, deleting, statusUpdating, loadFiles }: RenewalData,
  queryPending: boolean,
  converting: boolean,
  t: TFunction
) {
  const [renewalCheck, setRenewalCheck] = useState<RenewalCheck>();
  const [reauthorization, setReauthorization] = useState<{ file: AuthFileItem; scope: string }>();

  if (renewalCheck && renewalCheck.scope !== connectionGenerationKey) setRenewalCheck(undefined);
  if (
    reauthorization &&
    (reauthorization.scope !== connectionGenerationKey || !isCurrentLayer || serverIdMismatch)
  ) {
    setReauthorization(undefined);
  }

  const staleRenewals = unconfirmed(renewalCheck, connectionGenerationKey, filesSnapshotOrder);
  const refreshRenewal = () => loadFiles({ background: true, reportErrorToCaller: true });

  const refreshAfterAuthorization = () => {
    if (reauthorization) {
      const name = reauthorization.file.name;
      const order = captureAuthFileSnapshotOrder();
      setRenewalCheck((previous) => {
        const names = new Set(unconfirmed(previous, connectionGenerationKey, filesSnapshotOrder));
        names.add(name);
        return { scope: connectionGenerationKey, order, names };
      });
    }
    return refreshRenewal();
  };
  const retryRenewalCheck = async () => {
    try {
      await loadFiles({ reportErrorToCaller: true });
    } catch {
      setRenewalCheck((current) =>
        current && current === renewalCheck ? { ...current, retryFailed: true } : current
      );
    }
  };

  const getCodexRenewalActions = (file: AuthFileItem): CodexRenewalActions => {
    const disabled =
      disableControls ||
      !isCurrentLayer ||
      loading ||
      queryPending ||
      !!error ||
      !!staleRenewals?.has(file.name) ||
      deleting === file.name ||
      !!statusUpdating[file.name] ||
      converting;
    return {
      disabled,
      refresh: refreshRenewal,
      open: (target: AuthFileItem) => {
        if (!disabled && target === file && codexTarget(file) && !reauthorization)
          setReauthorization({ file, scope: connectionGenerationKey });
      },
    };
  };
  const currentTarget =
    reauthorization &&
    files.find(
      (file) =>
        file.name === reauthorization.file.name &&
        credentialIdentity(file) === credentialIdentity(reauthorization.file)
    );

  const warning = !serverIdMismatch &&
    !reauthorization &&
    staleRenewals &&
    files.some((file) => staleRenewals.has(file.name)) && (
      <div role="alert" className={styles.renewalWarning}>
        <span>
          {renewalCheck?.retryFailed
            ? t('codex_renewal.refresh_failed')
            : t('codex_renewal.stale', {
                defaultValue: 'Refresh the credential list to confirm the authorization result.',
              })}
        </span>
        <Button
          size="sm"
          variant="secondary"
          loading={loading}
          disabled={disableControls || loading || queryPending}
          onClick={() => void retryRenewalCheck()}
        >
          {t('codex_renewal.refresh')}
        </Button>
      </div>
    );

  const dialog = reauthorization?.scope === connectionGenerationKey &&
    isCurrentLayer &&
    !serverIdMismatch && (
      <CodexReauthorizationDialog
        key={connectionGenerationKey}
        file={reauthorization.file}
        available={
          !!currentTarget &&
          !!codexTarget(currentTarget) &&
          !!currentTarget.disabled === !!reauthorization.file.disabled &&
          !getCodexRenewalActions(currentTarget).disabled
        }
        onRefresh={refreshAfterAuthorization}
        onClose={() => setReauthorization(undefined)}
      />
    );

  return { getCodexRenewalActions, reauthorizing: !!reauthorization, warning, dialog };
}
