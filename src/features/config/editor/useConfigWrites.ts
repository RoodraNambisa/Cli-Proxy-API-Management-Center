import { apiKeysApi } from '@/services/api/apiKeys';
import { configFileApi } from '@/services/api/configFile';
import { ConfigWriteVersion, isConfigConflict } from '@/services/api/configVersion';
import { proxyIPApi } from '@/services/api/proxyIp';
import { readConfigDocument } from '../document/snapshot';
import { isInstanceMismatch, type EditorFeedback } from './feedback';
import { planConfigSave, type EditorDiff, type SavePlan } from './savePlan';
import type { ConfigSnapshots } from './useConfigSnapshots';
import type { EditorDraft, EditorForm } from './useEditorDraft';
import type { EditorRequests } from './useEditorRequests';
import { usePanelWrites, type ChangedPanels } from './usePanelWrites';

type SaveAccess = {
  connected: boolean;
  startupWriteBlocked: boolean;
  setDiff: (diff: EditorDiff | undefined) => void;
};

type SaveSnapshots = Pick<
  ConfigSnapshots,
  | 'revision'
  | 'versionConflict'
  | 'readback'
  | 'refreshSavedSnapshots'
  | 'refreshSharedConfig'
  | 'reportConflict'
>;

export function useConfigWrites(
  requests: EditorRequests,
  snapshots: SaveSnapshots,
  draft: EditorDraft,
  changed: ChangedPanels,
  feedback: EditorFeedback,
  { connected, startupWriteBlocked, setDiff }: SaveAccess
) {
  const { t, showNotification } = feedback;
  const { connection, key } = requests;
  const { revision, reportConflict, refreshSavedSnapshots, refreshSharedConfig } = snapshots;
  const panels = usePanelWrites(changed, requests, draft, snapshots, feedback);

  function start() {
    const signal = requests.startWrite();
    if (startupWriteBlocked) {
      showNotification(t('config_management.startup_read_only'), 'warning');
      return;
    }
    if (panels.validate()) return signal;
  }

  function failure(err: unknown, phase: 'panels' | 'preview' | 'confirm') {
    const mismatch = isInstanceMismatch(err);
    if (isConfigConflict(err) && (!mismatch || phase === 'confirm')) {
      reportConflict();
      return;
    }
    if (mismatch) return;
    if (phase === 'panels') {
      showNotification(err instanceof Error ? err.message : t('notification.save_failed'), 'error');
      return;
    }
    if (phase === 'confirm' && (err as { code?: string })?.code === 'config_save_unconfirmed')
      setDiff(undefined);
    const message = err instanceof Error ? err.message : '';
    showNotification(`${t('notification.save_failed')}: ${message}`, 'error');
  }

  async function prepare(form: EditorForm) {
    if (
      !connected ||
      snapshots.readback ||
      snapshots.versionConflict ||
      revision.current?.key !== key ||
      !requests.current()
    )
      return;
    const signal = start();
    if (!signal) return;
    const tag = revision.current.tag;
    const version = tag ? new ConfigWriteVersion(connection, tag, signal) : undefined;
    const panelsOnly = !draft.yamlDirty && changed.length > 0;
    if (draft.yamlDirty && draft.activeTab === 'visual' && form.visualParseError) {
      showNotification(t('config_management.visual_mode_save_blocked'), 'error');
      return;
    }

    requests.setSaving(true);
    try {
      if (panelsOnly) {
        await panels.saveOnly(version, signal, draft.saved);
        return;
      }
      await apiKeysApi.waitForGroupUpdates(signal);
      if (!requests.current(signal)) return;
      const latest = await readConfigDocument(connection, signal);
      if (!requests.current(signal)) return;
      const plan = planConfigSave(latest, revision.current, draft, form);
      if (plan.checkTimeContext) {
        try {
          const capability = await proxyIPApi.timeContext(connection, signal);
          if (!capability.capabilities.codex_time_context) throw new Error();
        } catch {
          if (requests.current(signal)) showNotification(t('proxy_ip.upgrade'), 'error');
          return;
        }
      }
      if (!requests.current(signal)) return;
      if (plan.original === plan.modified) {
        draft.adopt(plan.original);
        if (changed.length) await panels.saveOnly(version, signal, plan.original);
        else showNotification(t('config_management.diff.no_changes'), 'info');
        return;
      }
      setDiff(plan);
    } catch (err) {
      if (requests.current(signal)) failure(err, panelsOnly ? 'panels' : 'preview');
    } finally {
      if (requests.current(signal)) requests.setSaving(false);
    }
  }

  async function confirm(plan: SavePlan) {
    if (!connected || snapshots.versionConflict || !requests.current()) return;
    if (plan.revision.key !== key || revision.current?.key !== key) {
      showNotification(t('chatgpt_web.tls_trust_anchors.connection_changed'), 'error');
      return;
    }
    const signal = start();
    if (!signal) return;
    requests.setSaving(true);
    try {
      // Keep the reviewed bytes and chain one version through the YAML
      // write, each dirty panel and finally the verification read.
      const {
        original,
        modified,
        revision: { tag, encoding },
      } = plan;
      const version = tag ? new ConfigWriteVersion(connection, tag, signal) : undefined;
      const result = await configFileApi.saveConfigYaml(modified, {
        previousContent: original,
        encoding,
        expectedContent: version ? undefined : original,
        connection,
        signal,
        version,
      });
      if (!requests.current(signal)) return;
      setDiff(undefined);
      const panelResult = await panels.save(version, signal, modified);
      if (!requests.current(signal)) return;
      const verified = await refreshSavedSnapshots(
        {
          version,
          expected: modified,
          previous: original,
          commercialModeChanged: plan.commercialModeChanged,
          restartFields: result?.restartRequired ? result.restartFields : undefined,
        },
        true
      );
      if (!verified || !requests.current(signal)) return;
      await refreshSharedConfig();
      if (!requests.current(signal)) return;
      if (panelResult.failed.length) panels.summarize(panelResult, true);
      else if (!result?.restartRequired)
        showNotification(t('config_management.save_success'), 'success');
    } catch (err) {
      if (requests.current(signal)) failure(err, 'confirm');
    } finally {
      if (requests.current(signal)) requests.setSaving(false);
    }
  }
  return { prepare, confirm };
}
