import { apiKeyNamesEqual } from '@/utils/apiKeyGroups';
import { writeApiKeyNamesYaml } from '@/utils/apiKeyNamesYaml';
import {
  docHas,
  ensureMapInDoc,
  deleteIfMapEmpty,
  setBooleanInDoc,
  setStringInDoc,
  setIntFromStringInDoc,
} from '@/features/config/document/yaml';
import {
  splitApiKeysText,
  syncApiKeyGroupsInDoc,
  deleteLegacyApiKeysProvider,
} from '@/features/config/document/apiKeys';
import { serializeCodexCustomModelsForYaml } from '@/features/config/document/modelCatalog';
import { type WriteContext } from '@/features/config/document/writeContext';

export function writeAccess({ doc, values, baselineValues, currentYaml }: WriteContext) {
  setStringInDoc(doc, ['host'], values.host);
  setIntFromStringInDoc(doc, ['port'], values.port);

  if (docHas(doc, ['tls']) || values.tlsEnable || values.tlsCert.trim() || values.tlsKey.trim()) {
    ensureMapInDoc(doc, ['tls']);
    setBooleanInDoc(doc, ['tls', 'enable'], values.tlsEnable);
    setStringInDoc(doc, ['tls', 'cert'], values.tlsCert);
    setStringInDoc(doc, ['tls', 'key'], values.tlsKey);
    deleteIfMapEmpty(doc, ['tls']);
  }

  if (
    docHas(doc, ['remote-management']) ||
    values.rmAllowRemote ||
    values.rmSecretKey.trim() ||
    values.rmDisableControlPanel ||
    values.rmAuthFilesPagination ||
    values.rmLiveLogs ||
    values.rmDiagnosticsDetailLevel !== 'safe' ||
    values.rmAccessPath.trim() ||
    values.rmPanelRepo.trim()
  ) {
    ensureMapInDoc(doc, ['remote-management']);
    setBooleanInDoc(doc, ['remote-management', 'allow-remote'], values.rmAllowRemote);
    setStringInDoc(doc, ['remote-management', 'secret-key'], values.rmSecretKey);
    setBooleanInDoc(
      doc,
      ['remote-management', 'disable-control-panel'],
      values.rmDisableControlPanel
    );
    ensureMapInDoc(doc, ['remote-management', 'auth-files-pagination']);
    setBooleanInDoc(
      doc,
      ['remote-management', 'auth-files-pagination', 'enabled'],
      values.rmAuthFilesPagination
    );
    ensureMapInDoc(doc, ['remote-management', 'live-logs']);
    setBooleanInDoc(doc, ['remote-management', 'live-logs', 'enabled'], values.rmLiveLogs);
    ensureMapInDoc(doc, ['remote-management', 'diagnostics']);
    setStringInDoc(
      doc,
      ['remote-management', 'diagnostics', 'detail-level'],
      values.rmDiagnosticsDetailLevel
    );
    setStringInDoc(doc, ['remote-management', 'access-path'], values.rmAccessPath);
    setStringInDoc(doc, ['remote-management', 'panel-github-repository'], values.rmPanelRepo);
    if (docHas(doc, ['remote-management', 'panel-repo'])) {
      doc.deleteIn(['remote-management', 'panel-repo']);
    }
    deleteIfMapEmpty(doc, ['remote-management']);
  }

  setStringInDoc(doc, ['auth-dir'], values.authDir);
  const apiKeys = splitApiKeysText(values.apiKeysText);
  if (apiKeys.length > 0) {
    doc.setIn(['api-keys'], apiKeys);
  } else if (docHas(doc, ['api-keys'])) {
    doc.deleteIn(['api-keys']);
  }
  if (values.apiKeysText !== baselineValues.apiKeysText) {
    syncApiKeyGroupsInDoc(doc, currentYaml, splitApiKeysText(baselineValues.apiKeysText), apiKeys);
  }
  if (!apiKeyNamesEqual(values.apiKeyNames, baselineValues.apiKeyNames)) {
    writeApiKeyNamesYaml(
      doc,
      splitApiKeysText(baselineValues.apiKeysText),
      apiKeys,
      baselineValues.apiKeyNames,
      values.apiKeyNames
    );
  }
  deleteLegacyApiKeysProvider(doc);

  if (
    docHas(doc, ['codex-custom-models']) ||
    docHas(doc, ['codexCustomModels']) ||
    values.codexCustomModels.length > 0
  ) {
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
