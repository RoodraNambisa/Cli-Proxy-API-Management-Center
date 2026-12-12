import {
  docHas,
  ensureMapInDoc,
  deleteIfMapEmpty,
  setBooleanInDoc,
  setStringInDoc,
  setIntFromStringInDoc,
} from '@/features/config/document/yaml';
import { writeApiKeysInDoc } from '@/features/config/document/apiKeys';
import { serializeCodexCustomModelsForYaml } from '@/features/config/document/modelCatalog';
import { type WriteContext } from '@/features/config/document/writeContext';

export function writeAccess(context: WriteContext) {
  const { doc, values, dirtyFields } = context;
  if (dirtyFields.has('host')) setStringInDoc(doc, ['host'], values.host);
  if (dirtyFields.has('port')) setIntFromStringInDoc(doc, ['port'], values.port);

  if (dirtyFields.has('tlsEnable') || dirtyFields.has('tlsCert') || dirtyFields.has('tlsKey')) {
    ensureMapInDoc(doc, ['tls']);
    if (dirtyFields.has('tlsEnable')) setBooleanInDoc(doc, ['tls', 'enable'], values.tlsEnable);
    if (dirtyFields.has('tlsCert')) setStringInDoc(doc, ['tls', 'cert'], values.tlsCert);
    if (dirtyFields.has('tlsKey')) setStringInDoc(doc, ['tls', 'key'], values.tlsKey);
    deleteIfMapEmpty(doc, ['tls']);
  }

  if (
    dirtyFields.has('rmAllowRemote') ||
    dirtyFields.has('rmSecretKey') ||
    dirtyFields.has('rmDisableControlPanel') ||
    dirtyFields.has('rmAuthFilesPagination') ||
    dirtyFields.has('rmLiveLogs') ||
    dirtyFields.has('rmDiagnosticsDetailLevel') ||
    dirtyFields.has('rmAccessPath') ||
    dirtyFields.has('rmPanelRepo')
  ) {
    const root = 'remote-management';
    ensureMapInDoc(doc, [root]);
    if (dirtyFields.has('rmAllowRemote')) {
      setBooleanInDoc(doc, [root, 'allow-remote'], values.rmAllowRemote);
    }
    if (dirtyFields.has('rmSecretKey'))
      setStringInDoc(doc, [root, 'secret-key'], values.rmSecretKey);
    if (dirtyFields.has('rmDisableControlPanel')) {
      setBooleanInDoc(doc, [root, 'disable-control-panel'], values.rmDisableControlPanel);
    }
    if (dirtyFields.has('rmAuthFilesPagination')) {
      ensureMapInDoc(doc, [root, 'auth-files-pagination']);
      doc.setIn([root, 'auth-files-pagination', 'enabled'], values.rmAuthFilesPagination);
    }
    if (dirtyFields.has('rmLiveLogs')) {
      // Move the existing map with its options when editing legacy liveLogs.
      if (!docHas(doc, [root, 'live-logs']) && docHas(doc, [root, 'liveLogs'])) {
        doc.setIn([root, 'live-logs'], doc.getIn([root, 'liveLogs'], true));
        doc.deleteIn([root, 'liveLogs']);
      }
      ensureMapInDoc(doc, [root, 'live-logs']);
      doc.setIn([root, 'live-logs', 'enabled'], values.rmLiveLogs);
    }
    if (dirtyFields.has('rmDiagnosticsDetailLevel')) {
      ensureMapInDoc(doc, [root, 'diagnostics']);
      setStringInDoc(doc, [root, 'diagnostics', 'detail-level'], values.rmDiagnosticsDetailLevel);
      doc.deleteIn([root, 'diagnostics', 'detailLevel']);
    }
    if (dirtyFields.has('rmAccessPath')) {
      setStringInDoc(doc, [root, 'access-path'], values.rmAccessPath);
      doc.deleteIn([root, 'accessPath']);
    }
    if (dirtyFields.has('rmPanelRepo')) {
      setStringInDoc(doc, [root, 'panel-github-repository'], values.rmPanelRepo);
      doc.deleteIn([root, 'panel-repo']);
    }
    deleteIfMapEmpty(doc, [root]);
  }

  if (dirtyFields.has('authDir')) setStringInDoc(doc, ['auth-dir'], values.authDir);
  if (dirtyFields.has('apiKeysText') || dirtyFields.has('apiKeyNames')) {
    writeApiKeysInDoc(context);
  }

  if (dirtyFields.has('codexCustomModels')) {
    if (values.codexCustomModels.length > 0) {
      doc.setIn(
        ['codex-custom-models'],
        serializeCodexCustomModelsForYaml(values.codexCustomModels)
      );
    } else if (docHas(doc, ['codex-custom-models'])) {
      doc.deleteIn(['codex-custom-models']);
    }

    if (docHas(doc, ['codexCustomModels'])) {
      doc.deleteIn(['codexCustomModels']);
    }
  }
}
