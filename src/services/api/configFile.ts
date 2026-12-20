/**
 * Configuration file API (/config.yaml).
 */

import { apiClient, type ApiClientConnectionSnapshot } from './client';

import { strongConfigETag, type ConfigWriteVersion } from './configVersion';

import i18n from '@/i18n';

import { compareConfigYaml } from './configYaml/document';
import { checkServerSettings, requireCurrentConnection } from './configYaml/settings';
import { checkWebImages } from './configYaml/images';
import { checkProviderSettings } from './configYaml/providers';
export { requireYamlDocumentSupport } from './configYaml/settings';

export type ConfigYamlEncoding = 'utf-8' | 'utf-16le' | 'utf-16be';

function decodeYaml(data: unknown): { text: string; encoding: ConfigYamlEncoding } {
  // Some transports return already-decoded strings. For the browser request
  // retain BOMs and reject invalid bytes instead of silently replacing them.
  if (typeof data === 'string') return { text: data, encoding: 'utf-8' };
  if (!(data instanceof ArrayBuffer)) throw new Error(i18n.t('yaml_documents.encoding'));
  const bytes = new Uint8Array(data);
  const encoding =
    bytes[0] === 0xff && bytes[1] === 0xfe
      ? 'utf-16le'
      : bytes[0] === 0xfe && bytes[1] === 0xff
        ? 'utf-16be'
        : 'utf-8';
  try {
    const text = new TextDecoder(encoding, { fatal: true, ignoreBOM: true }).decode(bytes);
    return { text, encoding };
  } catch {
    throw new Error(i18n.t('yaml_documents.encoding'));
  }
}

function encodeYaml(content: string, encoding: ConfigYamlEncoding) {
  if (encoding === 'utf-8') return content;
  const text = content.startsWith('\uFEFF') ? content : '\uFEFF' + content;
  const buffer = new ArrayBuffer(text.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < text.length; i++)
    view.setUint16(i * 2, text.charCodeAt(i), encoding === 'utf-16le');
  return buffer;
}

export type ConfigYamlSaveResult = { restartRequired: boolean; restartFields: string[] };

const startupFields = new Set([
  'host',
  'port',
  'tls',
  'auth-dir',
  'commercial-mode',
  'remote-management.access-path',
]);

function yamlWriteResult(data: unknown): ConfigYamlSaveResult {
  // Older endpoints can return no body. A successful HTTP status from an
  // intermediary serving HTML is not an acknowledgement of the YAML write.
  const result = data && typeof data === 'object' ? (data as Record<string, unknown>) : undefined;
  if (
    (typeof data === 'string' && data.trimStart().startsWith('<')) ||
    result?.ok === false ||
    result?.error ||
    (result?.status !== undefined && result.status !== 'ok') ||
    (result?.applied === false && result.restart_required !== true)
  ) {
    throw Object.assign(
      new Error(
        i18n.t('yaml_documents.invalid_reply', {
          defaultValue: 'The server did not confirm the save. Your edits have been kept.',
        })
      ),
      { code: 'config_save_unconfirmed' }
    );
  }
  return {
    restartRequired: result?.restart_required === true,
    restartFields: Array.isArray(result?.restart_fields)
      ? result.restart_fields.filter(
          (field): field is string => typeof field === 'string' && startupFields.has(field)
        )
      : [],
  };
}

export const configFileApi = {
  async fetchConfigYaml(
    connection?: ApiClientConnectionSnapshot,
    signal?: AbortSignal,
    onVersion?: (etag: string | undefined, encoding?: ConfigYamlEncoding) => void
  ): Promise<string> {
    const request = {
      responseType: 'arraybuffer' as const,
      headers: { Accept: 'application/yaml, text/yaml, text/plain' },
      signal,
    };
    const response = connection
      ? await apiClient.requestRawAtConnection(connection, {
          ...request,
          method: 'GET',
          url: '/config.yaml',
        })
      : await apiClient.getRaw('/config.yaml', request);
    const { text, encoding } = decodeYaml(response.data);
    onVersion?.(strongConfigETag(response.headers), encoding);
    return text;
  },

  async saveConfigYaml(
    content: string,
    options: {
      previousContent?: string;
      encoding?: ConfigYamlEncoding;
      // Exact server text for a final check on connections without a strong ETag.
      expectedContent?: string;
      version?: ConfigWriteVersion;
      connection?: ApiClientConnectionSnapshot;
      signal?: AbortSignal;
      // Distinguish a lost PUT response from a failed preflight on the same connection.
      onWriteStart?: () => void;
    } = {}
  ): Promise<ConfigYamlSaveResult | void> {
    const {
      previousContent,
      encoding = 'utf-8',
      expectedContent,
      connection: suppliedConnection,
      signal,
      version,
    } = options;
    const snapshot = version?.connection ?? suppliedConnection ?? apiClient.captureConnection();

    const draft = compareConfigYaml(content, previousContent, expectedContent);
    const settings = await checkServerSettings(draft, snapshot, signal);
    const imageWarning = await checkWebImages(draft, snapshot, signal);
    const connectionError = settings.connectionError ?? imageWarning;
    const connection = await checkProviderSettings(
      draft.current.root,
      snapshot,
      suppliedConnection,
      settings.pinConnection || Boolean(connectionError),
      signal
    );

    const ensureWritable = () => {
      if (connectionError) requireCurrentConnection(snapshot, connectionError);
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    };
    ensureWritable();
    // Older servers cannot enforce If-Match. Keep this check adjacent to the PUT.
    if (!version && suppliedConnection && expectedContent !== undefined) {
      let etag: string | undefined;
      let latestEncoding: ConfigYamlEncoding = 'utf-8';
      const latest = await configFileApi.fetchConfigYaml(
        suppliedConnection,
        signal,
        (tag, codec) => {
          etag = tag;
          latestEncoding = codec ?? 'utf-8';
        }
      );
      ensureWritable();
      if (etag !== undefined || latest !== expectedContent || latestEncoding !== encoding) {
        throw Object.assign(new Error('Config changed'), { status: 412 });
      }
    }
    const request = {
      signal,
      headers: {
        'Content-Type': 'application/yaml',
        Accept: 'application/json, text/plain, */*',
      },
    };
    const body = encodeYaml(content, encoding);
    options.onWriteStart?.();
    const response = version
      ? await version.write('PUT', '/config.yaml', body, request)
      : connection
        ? await apiClient.putAtConnection(connection, '/config.yaml', body, request)
        : await apiClient.put('/config.yaml', body, request);
    return yamlWriteResult(response);
  },
};
