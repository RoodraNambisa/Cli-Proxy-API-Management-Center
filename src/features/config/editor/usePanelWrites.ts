import { assertNotAborted } from '@/services/api/requestSignal';
import { useNavigate } from 'react-router-dom';
import { requireYamlDocumentSupport } from '@/services/api/configFile';
import type { ConfigWriteVersion } from '@/services/api/configVersion';
import { readConfigDocument } from '../document/snapshot';
import { parseConfigStream } from '@/configuration/yaml/stream';
import { saveChangedPanels, type PanelSaveResult } from '../useConfigPanels';
import { verifyLegacyPanelBase } from './documentChecks';
import type { EditorFeedback } from './feedback';
import type { ConfigSnapshots } from './useConfigSnapshots';
import type { EditorDraft } from './useEditorDraft';
import type { EditorRequests } from './useEditorRequests';

export type ChangedPanels = Parameters<typeof saveChangedPanels>[0];

export function usePanelWrites(
  changed: ChangedPanels,
  { connection }: EditorRequests,
  {
    revealFailedPanel,
    handleTabChange,
    verifyDocumentTail,
  }: Pick<EditorDraft, 'revealFailedPanel' | 'handleTabChange' | 'verifyDocumentTail'>,
  {
    revision,
    refreshSavedSnapshots,
    refreshSharedConfig,
  }: Pick<ConfigSnapshots, 'revision' | 'refreshSavedSnapshots' | 'refreshSharedConfig'>,
  { t, showNotification }: EditorFeedback
) {
  const navigate = useNavigate();
  function validate() {
    const invalid = changed.filter(({ ref }) => ref.current?.validate() !== true);
    if (!invalid.length) return true;
    if (!handleTabChange('visual')) return false;
    navigate('/config?section=' + invalid[0].id, { replace: true });
    showNotification(t('config_management.settings_center.sidecar_validation_failed'), 'error');
    return false;
  }

  async function save(
    version: ConfigWriteVersion | undefined,
    signal: AbortSignal,
    expected: string
  ) {
    const result = await saveChangedPanels(changed, version, signal, async (previousWrite) => {
      // A legacy panel could drop a document added since load. Re-read
      // immediately before each write, including after the YAML write.
      const current = await readConfigDocument(connection, signal);
      assertNotAborted(signal);
      verifyLegacyPanelBase(
        current,
        expected,
        revision.current?.encoding ?? 'utf-8',
        previousWrite,
        verifyDocumentTail
      );
    });
    assertNotAborted(signal);
    if (result.failed.length) {
      revealFailedPanel();
      navigate('/config?section=' + result.failed[0], { replace: true });
    }
    return result;
  }

  function summarize(result: PanelSaveResult, yamlSaved: boolean) {
    if (result.failed.length === 0) return;
    if (yamlSaved) {
      showNotification(t('config_management.settings_center.partial_save'), 'warning');
    } else if (result.succeeded.length > 0) {
      showNotification(t('config_management.settings_center.sidecar_partial_save'), 'warning');
    }
  }

  async function saveOnly(
    version: ConfigWriteVersion | undefined,
    signal: AbortSignal,
    expected: string
  ) {
    // Panel-only writes can also cause the server to re-encode config.yaml.
    const { multiple } = parseConfigStream(expected);
    if (multiple) await requireYamlDocumentSupport(connection, signal);
    const result = await save(version, signal, expected);
    if (result.succeeded.length > 0) {
      const verified = await refreshSavedSnapshots({ version, expected });
      assertNotAborted(signal);
      if (verified) await refreshSharedConfig();
    }
    assertNotAborted(signal);
    summarize(result, false);
  }
  return { validate, save, saveOnly, summarize };
}
