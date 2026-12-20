import { normalizeClientApiKeyGroups } from '@/utils/apiKeyGroups';
import { readApiKeyGroups, resolveApiKeysText } from './apiKeys';
import { parseCodexCustomModels } from './modelCatalog';
import { readRequestCapture } from './readObservability';
import { asRecord, type YamlDocument } from './yaml';

export function readApiKeyNames(document: YamlDocument) {
  const apiKeyGroups = normalizeClientApiKeyGroups(readApiKeyGroups(document));
  return Object.fromEntries(
    apiKeyGroups.filter((group) => group.name).map((group) => [group.apiKey, group.name!])
  );
}

export function readAccess(
  document: YamlDocument,
  parsed: Record<string, unknown>,
  apiKeyNames: Record<string, string>
) {
  const tls = asRecord(parsed.tls);
  const remoteManagement = asRecord(parsed['remote-management']);
  const authFilesPagination = asRecord(remoteManagement?.['auth-files-pagination']);
  const liveLogs = asRecord(remoteManagement?.['live-logs'] ?? remoteManagement?.liveLogs);
  const diagnostics = asRecord(remoteManagement?.diagnostics);
  const detailLevel = diagnostics?.['detail-level'] ?? diagnostics?.detailLevel;
  const diagnosticsDetailLevel =
    typeof detailLevel === 'string' && detailLevel.trim().toLowerCase() === 'full'
      ? 'full'
      : 'safe';
  return {
    host: typeof parsed.host === 'string' ? parsed.host : '',
    port: String(parsed.port ?? ''),

    tlsEnable: Boolean(tls?.enable),
    tlsCert: typeof tls?.cert === 'string' ? tls.cert : '',
    tlsKey: typeof tls?.key === 'string' ? tls.key : '',

    rmAllowRemote: Boolean(remoteManagement?.['allow-remote']),
    rmSecretKey:
      typeof remoteManagement?.['secret-key'] === 'string' ? remoteManagement['secret-key'] : '',
    rmDisableControlPanel: Boolean(remoteManagement?.['disable-control-panel']),
    rmAuthFilesPagination: Boolean(authFilesPagination?.enabled),
    rmLiveLogs: Boolean(liveLogs?.enabled),
    ...readRequestCapture(document, remoteManagement?.['request-capture']),
    rmDiagnosticsDetailLevel: diagnosticsDetailLevel,
    rmAccessPath:
      typeof remoteManagement?.['access-path'] === 'string'
        ? remoteManagement['access-path']
        : typeof remoteManagement?.accessPath === 'string'
          ? remoteManagement.accessPath
          : '',
    rmPanelRepo:
      typeof remoteManagement?.['panel-github-repository'] === 'string'
        ? remoteManagement['panel-github-repository']
        : typeof remoteManagement?.['panel-repo'] === 'string'
          ? remoteManagement['panel-repo']
          : '',

    authDir: typeof parsed['auth-dir'] === 'string' ? parsed['auth-dir'] : '',
    apiKeysText: resolveApiKeysText(parsed, document),
    apiKeyNames,
    codexCustomModels: parseCodexCustomModels(
      parsed['codex-custom-models'] ?? parsed.codexCustomModels
    ),
  } as const;
}
