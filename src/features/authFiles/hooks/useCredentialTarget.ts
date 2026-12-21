import { credentialChanged } from '../credentialChange';
import { useEffect, useMemo, useState } from 'react';
import { useManagementRequest } from '@/hooks/useManagementRequest';
import { useTranslation } from 'react-i18next';
import { apiKeysApi, type ApiKeyAccessSnapshot } from '@/services/api/apiKeys';
import { authFilesApi } from '@/services/api/authFiles';
import { copyToClipboard } from '@/utils/clipboard';
import { maskApiKey } from '@/utils/format';
import { normalizeAuthIndex } from '@/utils/usage';
import { isRuntimeOnlyAuthFile } from '@/features/authFiles/constants';
import { useNotificationStore } from '@/stores';
import type { AuthFileItem } from '@/types';
function allowedTargets(access?: ApiKeyAccessSnapshot) {
  if (!access?.credentialTargetingSupported) return [];
  const groups = new Map(access.groups.map((group) => [group.apiKey, group]));
  return access.keys.flatMap((key) => {
    const group = groups.get(key);
    return group?.allowCredentialTargeting ? [group] : [];
  });
}

export function useCredentialTarget(
  file: AuthFileItem,
  changedTarget: boolean,
  onSaved: () => Promise<unknown>
) {
  const { t } = useTranslation();
  const notify = useNotificationStore((state) => state.showNotification);
  const index = normalizeAuthIndex(file.auth_index ?? file.authIndex) ?? '';
  const [savedAlias, setSavedAlias] = useState(String(file.routing_alias ?? ''));
  const [alias, setAlias] = useState(savedAlias);
  const [snapshot, setSnapshot] = useState<ApiKeyAccessSnapshot>();
  const [keyIndex, setKeyIndex] = useState('0');
  const read = useManagementRequest();
  const actions = useManagementRequest(changedTarget ? 'changed' : file.credential_revision);
  const [submitting, setSubmitting] = useState<typeof actions>();
  const busy = submitting === actions;

  const [error, setError] = useState('');
  const normalized = alias.trim().toLowerCase();
  const valid = normalized === '' || /^[a-z0-9_-]{1,64}$/.test(normalized);
  const changed = normalized !== savedAlias;
  const targets = useMemo(() => allowedTargets(snapshot), [snapshot]);
  const selected = targets[Number(keyIndex)];
  const options = useMemo(
    () =>
      targets.map(({ apiKey, name }, index) => ({
        value: String(index),
        label: `${name || `#${index + 1}`} · ${maskApiKey(apiKey)}`,
      })),
    [targets]
  );
  const apiKey = selected?.apiKey;
  const supported = !changedTarget && snapshot?.credentialTargetingSupported === true;
  const editable = !busy && supported && !isRuntimeOnlyAuthFile(file);
  const canSave = editable && changed && valid;
  const canCopy = !!(supported && apiKey && index && !changed && !busy);
  useEffect(() => {
    const operation = read.begin();
    setSnapshot(undefined);
    if (!operation) return;
    void apiKeysApi.getAccessSnapshot(operation.signal).then(
      (value) => {
        if (operation.finish()) setSnapshot(value);
      },
      (err) => {
        if (operation.finish())
          setError(err instanceof Error ? err.message : t('credential_target.failed'));
      }
    );
    return () => read.cancel();
  }, [read, t]);

  const saveAlias = async () => {
    if (!canSave) return;
    const request = actions.begin('exclusive');
    if (!request) return;
    setSubmitting(actions);
    setError('');
    try {
      const patch = { routing_alias: normalized };
      if (file.credential_revision === undefined) await authFilesApi.patchFields(file.name, patch);
      else await authFilesApi.patchFields(file.name, patch, file.credential_revision);
      if (!request.current()) return;
      setSavedAlias(normalized);
      setAlias(normalized);
      try {
        await onSaved();
      } catch {
        if (request.current()) notify(t('notification.refresh_failed'), 'warning');
      }
    } catch (err) {
      if (request.current())
        setError(
          credentialChanged(err)
            ? t('credential_desk.edit_changed')
            : err instanceof Error
              ? err.message
              : t('credential_target.failed')
        );
    } finally {
      if (request.finish()) setSubmitting(undefined);
    }
  };
  const copy = async () => {
    if (!canCopy || !apiKey) return;
    const request = actions.begin('exclusive');
    if (!request) return;
    const ok = await copyToClipboard(`${apiKey}-auth-${savedAlias || index}`).catch(() => false);
    if (!request.finish()) return;
    notify(
      t(ok ? 'credential_target.copied' : 'credential_target.failed'),
      ok ? 'success' : 'error'
    );
  };
  const policy =
    selected && supported && snapshot?.credentialTargetOptionsSupported
      ? {
          limits: selected.credentialTargetRespectRequestLimit,
          state: selected.credentialTargetRespectStatePolicy,
          guard: selected.credentialTargetResponseGuard,
          model: selected.credentialTargetResponseModelRewrite,
        }
      : null;
  return {
    index,
    alias,
    setAlias,
    keyIndex,
    setKeyIndex,
    options,
    supported,
    loaded: !!snapshot,
    valid,
    busy,
    error: changedTarget ? t('codex_renewal.changed') : error,
    editable,
    canSave,
    canCopy,
    copy,
    saveAlias,
    policy,
  };
}
