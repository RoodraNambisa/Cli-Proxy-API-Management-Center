import type { AxiosRequestConfig, AxiosResponse } from 'axios';
import type { ApiError } from '@/types';
import { apiClient, type ApiClientConnectionSnapshot } from './client';
import { assertNotAborted, withRequestSignal } from './requestSignal';
import { strongConfigETag } from './configVersion';
import { SERVER_ID_MISMATCH, staleConnectionError } from './serverIdentity';

export interface ConfigFieldOptions {
  signal?: AbortSignal;
  connection?: ApiClientConnectionSnapshot;
}

export interface ConfigFieldSnapshot<T> {
  readonly value: T | undefined;
  readonly etag: string;
  readonly exists: boolean;
}

export type ConfigFieldVersion = string | ConfigFieldSnapshot<unknown>;

export interface ConfigFieldWriteResult {
  etag: string;
  restartRequired?: boolean;
}

export type ConfigFieldError = ApiError & { retryable: boolean };
export const CONFIG_FIELDS_CAPABILITY = 'config-fields-supported';

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const own = (value: object, key: string) => Object.prototype.hasOwnProperty.call(value, key);

// Both GET /config and the platform's normalized Config retain this literal flag.
export function supportsConfigFields(config: unknown): boolean {
  if (!record(config)) return false;
  const raw = !own(config, CONFIG_FIELDS_CAPABILITY) && own(config, 'raw') ? config.raw : config;
  return (
    record(raw) && own(raw, CONFIG_FIELDS_CAPABILITY) && raw[CONFIG_FIELDS_CAPABILITY] === true
  );
}

function failure(
  code: string,
  message: string,
  status?: number,
  retryable = false
): ConfigFieldError {
  const data = { code, message, error: code, retryable };
  return Object.assign(new Error(message), {
    name: 'ApiError',
    status,
    code,
    retryable,
    data,
    details: data,
  });
}

function unsupported() {
  // Match the platform's upgrade prompt for unavailable management methods.
  return failure(
    'config_fields_unsupported',
    'This server does not support configuration fields.',
    405
  );
}

function fieldError(status: number, body: unknown) {
  const data = record(body) ? body : {};
  const code = typeof data.code === 'string' ? data.code : data.error;
  if (typeof code === 'string' && /^[a-z][a-z0-9_]{0,95}$/.test(code)) {
    const message = typeof data.message === 'string' && data.message ? data.message : code;
    return failure(code, message, status, data.retryable === true);
  }
  return failure('config_field_request_failed', 'Configuration field request failed.', status);
}

const unsafeKey = (key: string) =>
  key === '__proto__' || key === 'constructor' || key === 'prototype' || key === '<<';
const utf8 = new TextEncoder();
const invalidPath = () => failure('invalid_path', 'Invalid configuration field path.');

// Refuse credentials and management access settings before transmitting them.
// The server still enforces the live schema, runtime role and protected descendants.
const protectedRoot = new Set([
  'server-id',
  'runtime-role',
  'host',
  'port',
  'auth-dir',
  'tls',
  'trusted-proxies',
  'google-ultra',
  'api-keys',
  'api-key-groups',
  'openai-compatibility',
  'gemini-api-key',
  'generative-language-api-key',
  'interactions-api-key',
  'codex-api-key',
  'claude-api-key',
  'xai-api-key',
  'meta-api-key',
  'vertex-api-key',
]);

function guardField(key: string, write = false, merge = false) {
  const [root, child] = key.split('/', 2);
  if (
    protectedRoot.has(root) ||
    (['oauth-model-alias', 'oauth-excluded-models', 'oauth-settings'].includes(root) &&
      child?.toLowerCase() === 'gemini-cli') ||
    (root === 'remote-management' &&
      (child ? !['live-logs', 'diagnostics'].includes(child) : write && !merge)) ||
    /^(?:sentinel-solver\/(?:api-keys|access-path)|xai\/headers|chatgpt-web\/sentinel\/remote\/nodes)(?:\/|$)/.test(
      key
    ) ||
    (write && /^(?:proxy-pools|codex\/live-media-relay\/ice-servers)(?:\/|$)/.test(key))
  ) {
    throw failure(
      'forbidden_field',
      'This setting requires a dedicated configuration interface.',
      403
    );
  }
}

function guardUpdate(key: string, value: unknown, merge: boolean) {
  guardField(key, true, merge && record(value));
  // Only these ancestors can contain a protected child. Do not walk large
  // dynamic model maps or interpret their keys as top-level settings.
  if (
    record(value) &&
    [
      '',
      'remote-management',
      'oauth-model-alias',
      'oauth-excluded-models',
      'oauth-settings',
      'sentinel-solver',
      'xai',
      'chatgpt-web',
      'chatgpt-web/sentinel',
      'chatgpt-web/sentinel/remote',
      'codex',
      'codex/live-media-relay',
    ].includes(key)
  ) {
    for (const child of Object.keys(value)) {
      if (!child || unsafeKey(child)) throw invalidPath();
      guardUpdate(key ? key + '/' + child : child, value[child], merge);
    }
  }
}

function fieldPath(path: string[]) {
  if (!Array.isArray(path) || !path.length || path.length > 64) throw invalidPath();
  const encoded: string[] = [];
  for (const part of path) {
    if (
      typeof part !== 'string' ||
      !part ||
      part === '.' ||
      part === '..' ||
      unsafeKey(part) ||
      /[\s\p{Cc}%\\/?#[\]]/u.test(part) ||
      part.length > 512 ||
      utf8.encode(part).length > 512
    ) {
      throw invalidPath();
    }
    try {
      // Keep dynamic keys literal through the client's legacy endpoint alias.
      encoded.push(
        encodeURIComponent(part).replace(
          /^generative-language-api-key\b/,
          '%67enerative-language-api-key'
        )
      );
    } catch {
      throw invalidPath();
    }
  }
  const key = path.join('/');
  if (utf8.encode(key).length + 1 > 4096) throw invalidPath();
  guardField(key);
  return { key, url: '/config/' + encoded.join('/') };
}

// Serialize before any await. JSON.stringify alone silently drops undefined
// properties, converts non-finite numbers to null and applies custom toJSON.
function encodeValue(value: unknown): string {
  let body: string;
  try {
    body = JSON.stringify(value, function (key, item: unknown) {
      if (unsafeKey(key) || Object.getOwnPropertyDescriptor(this, key)?.value !== item)
        throw new TypeError();
      if (item === null || typeof item === 'boolean' || typeof item === 'string') return item;
      if (
        typeof item === 'number' &&
        Number.isFinite(item) &&
        (!Number.isInteger(item) || Number.isSafeInteger(item))
      )
        return item;
      if (Array.isArray(item)) return item;
      if (record(item)) {
        const proto = Object.getPrototypeOf(item);
        if (proto === Object.prototype || proto === null) return item;
      }
      throw new TypeError();
    });
  } catch {
    throw failure('invalid_json', 'Expected a JSON value that can be saved without loss.');
  }
  if (utf8.encode(body).length > 16 * 1024 * 1024) {
    throw failure('body_too_large', 'Configuration request exceeds the size limit.');
  }
  return body;
}

function requireTag(value: unknown): string {
  const tag = strongConfigETag({ etag: value });
  // A single opaque entity tag. Never accept a wildcard or an If-Match list.
  if (!tag || !/^"[\x21\x23-\x7e\x80-\xff]+"$/.test(tag)) {
    throw failure(
      'invalid_config_etag',
      'A strong configuration version is required. Read the field again.'
    );
  }
  return tag;
}

function responseTag(response: AxiosResponse<unknown>) {
  const headers = response.headers;
  const raw =
    typeof headers?.get === 'function'
      ? headers.get('etag')
      : Object.entries(headers ?? {}).find(([key]) => key.toLowerCase() === 'etag')?.[1];
  return requireTag(raw);
}

interface FieldRead {
  issued: number;
  active: number;
  accepted: number;
  etag?: string;
}

interface FieldSession {
  supported: boolean;
  validators: Set<string>;
  probes: Map<AbortSignal, Promise<boolean>>;
  reads: Map<string, FieldRead>;
}

interface Scope {
  explicit: boolean;
  connection: ApiClientConnectionSnapshot;
  session: FieldSession;
  lifetime: AbortSignal;
  signal: AbortSignal;
}

// The platform retires the lifetime signal on logout, reconnect or server
// mismatch. Keep capabilities and pending reads scoped to that exact login.
const sessions = new WeakMap<AbortSignal, FieldSession>();
const originals = new WeakMap<
  ConfigFieldSnapshot<unknown>,
  { key: string; lifetime: AbortSignal; body?: string }
>();

function scopeFor(options: ConfigFieldOptions = {}): Scope {
  const connection = options.connection ?? apiClient.captureConnection();
  const lifetime = apiClient.streamSignal(connection);
  if (!lifetime || lifetime.aborted) throw staleConnectionError();
  let session = sessions.get(lifetime);
  if (!session) {
    session = { supported: false, validators: new Set(), probes: new Map(), reads: new Map() };
    sessions.set(lifetime, session);
  }
  const signal = options.signal ?? lifetime;
  assertNotAborted(signal);
  return { connection, lifetime, signal, session, explicit: !!options.connection };
}

// Raw version strings are valid across fields, but not across logins. Keep
// recent receipts only. Long-lived editors can always supply their original
// connection or the exact read snapshot without relying on this cache.
function rememberTag(session: FieldSession, tag: string) {
  const tags = session.validators;
  tags.delete(tag);
  tags.add(tag);
  if (tags.size > 64) tags.delete(tags.values().next().value!);
}

function originalFor(scope: Scope, key: string, snapshot: ConfigFieldSnapshot<unknown>) {
  const original = originals.get(snapshot);
  if (!original || original.key !== key) throw invalidPath();
  if (original.lifetime !== scope.lifetime) throw staleConnectionError();
  return original;
}

function assertCurrent(scope: Scope) {
  if (apiClient.streamSignal(scope.connection) !== scope.lifetime) throw staleConnectionError();
  assertNotAborted(scope.signal);
}

async function request(scope: Scope, config: AxiosRequestConfig): Promise<AxiosResponse<unknown>> {
  assertCurrent(scope);
  try {
    const response = await withRequestSignal(scope.signal, scope.lifetime, (signal) =>
      apiClient.requestRawAtConnection(scope.connection, { ...config, signal })
    );
    assertCurrent(scope);
    return response;
  } catch (err) {
    const error = err as ApiError;
    if (error?.code === SERVER_ID_MISMATCH) throw err;
    assertCurrent(scope);
    if (
      error?.status &&
      record(error.data) &&
      (typeof error.data.code === 'string' || error.data.error === 'config_changed')
    ) {
      throw fieldError(error.status, error.data);
    }
    throw err;
  }
}

async function probe(scope: Scope): Promise<boolean> {
  const { session, signal } = scope;
  if (session.supported) return true;
  // Share only requests with identical cancellation ownership.
  const pending = session.probes.get(signal);
  if (pending) return pending;
  const check = request(scope, { method: 'GET', url: '/config' })
    .then(({ data }) => {
      session.supported = supportsConfigFields(data);
      return session.supported;
    })
    .catch((error: ApiError) => {
      if ([404, 405, 501].includes(error?.status ?? 0)) return false;
      throw error;
    })
    .finally(() => session.probes.delete(signal));
  session.probes.set(signal, check);
  return check;
}

async function requireSupport(scope: Scope) {
  const supported = await probe(scope);
  assertCurrent(scope);
  if (!supported) throw unsupported();
}

function changed() {
  return failure('config_changed', 'The configuration changed. Read the field again.', 409);
}

async function get<T = unknown>(
  path: string[],
  options?: ConfigFieldOptions
): Promise<ConfigFieldSnapshot<T>> {
  const { key, url } = fieldPath(path);
  const scope = scopeFor(options);
  const { reads } = scope.session;
  const read = reads.get(key) ?? { issued: 0, active: 0, accepted: 0 };
  reads.set(key, read);
  const order = ++read.issued;
  read.active++;
  try {
    await requireSupport(scope);
    // ApiClient converts HTTP errors to ApiError and drops response headers.
    // Only field GET needs access to the original 404's strong validator.
    const response = await request(scope, {
      method: 'GET',
      url,
      validateStatus: (status) => status === 200 || status === 404,
    });
    assertCurrent(scope);
    const { status, data } = response;
    const exists = status === 200;
    if (!exists && !(status === 404 && record(data) && data.code === 'not_found')) {
      throw fieldError(status, data);
    }
    if (
      exists &&
      (!record(data) || data.path !== key || !own(data, 'value') || data.value === undefined)
    ) {
      throw failure(
        'invalid_config_response',
        'The server returned an unexpected configuration field.'
      );
    }
    // Unknown fields and missing files use the same not_found code, without a tag.
    let etag: string;
    try {
      etag = responseTag(response);
    } catch (error) {
      if (!exists) throw fieldError(status, data);
      throw error;
    }
    if (reads.get(key) !== read || (read.accepted > order && read.etag !== etag)) throw changed();
    read.accepted = Math.max(read.accepted, order);
    read.etag = etag;
    const value = exists ? (data as { value: T }).value : undefined;
    const snapshot = Object.freeze({ value, exists, etag });
    originals.set(snapshot, {
      key,
      lifetime: scope.lifetime,
      body: exists ? encodeValue(value) : undefined,
    });
    rememberTag(scope.session, etag);
    return snapshot;
  } finally {
    if (--read.active === 0 && reads.get(key) === read) reads.delete(key);
  }
}

async function write(
  scope: Scope,
  method: 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  body: string | undefined,
  version: ConfigFieldVersion,
  field?: string
): Promise<ConfigFieldWriteResult> {
  const snapshot = typeof version === 'object' && version !== null ? version : undefined;
  if (snapshot) {
    if (!field) throw invalidPath();
    originalFor(scope, field, snapshot);
  }
  const tag = requireTag(snapshot ? snapshot.etag : version);
  await requireSupport(scope);
  if (!snapshot && !scope.explicit && !scope.session.validators.has(tag)) throw changed();
  // Never fetch a fresher validator for an existing draft or retry a mutation.
  const response = await request(scope, {
    method,
    url,
    headers: { 'If-Match': tag, 'Content-Type': 'application/json' },
    data: body,
    transformRequest: (data) => data,
  }).finally(() => {
    // The tag covers the entire file. A response lost after submission can
    // also mean that an older read no longer represents the current file.
    scope.session.reads.clear();
  });
  assertCurrent(scope);
  const { data, status } = response;
  if (status !== 200) throw fieldError(status, data);
  if (
    !record(data) ||
    data.status !== 'ok' ||
    typeof data.applied !== 'boolean' ||
    (!data.applied && data.restart_required !== true) ||
    (data.restart_required !== undefined && typeof data.restart_required !== 'boolean')
  ) {
    throw failure(
      'invalid_config_response',
      'Could not confirm the update. Read the configuration again.'
    );
  }
  const result: ConfigFieldWriteResult = { etag: responseTag(response) };
  rememberTag(scope.session, result.etag);
  if (typeof data.restart_required === 'boolean') result.restartRequired = data.restart_required;
  return result;
}

export const configFieldsApi = {
  async supported(options?: ConfigFieldOptions) {
    const scope = scopeFor(options);
    const supported = await probe(scope);
    assertCurrent(scope);
    return supported;
  },

  get,

  async put(
    path: string[],
    value: unknown,
    version: ConfigFieldVersion,
    options?: ConfigFieldOptions
  ) {
    const { key, url } = fieldPath(path);
    guardUpdate(key, value, false);
    return write(scopeFor(options), 'PUT', url, encodeValue(value), version, key);
  },

  async patch(
    path: string[],
    value: unknown,
    version: ConfigFieldVersion,
    options?: ConfigFieldOptions
  ) {
    const { key, url } = fieldPath(path);
    guardUpdate(key, value, true);
    return write(scopeFor(options), 'PATCH', url, encodeValue(value), version, key);
  },

  async patchRoot(value: Record<string, unknown>, etag: string, options?: ConfigFieldOptions) {
    if (!record(value)) throw failure('config_must_be_object', 'A root patch requires an object.');
    guardUpdate('', value, true);
    return write(scopeFor(options), 'PATCH', '/config', encodeValue(value), etag);
  },

  async delete(path: string[], version: ConfigFieldVersion, options?: ConfigFieldOptions) {
    const { key, url } = fieldPath(path);
    guardField(key, true);
    return write(scopeFor(options), 'DELETE', url, undefined, version, key);
  },

  // Undo only the selected field, against the version returned by its write.
  async restore(
    path: string[],
    before: ConfigFieldSnapshot<unknown>,
    etag: string,
    options?: ConfigFieldOptions
  ) {
    const { key, url } = fieldPath(path);
    const scope = scopeFor(options);
    const original = originalFor(scope, key, before);
    guardField(key, true);
    return write(
      { ...scope, explicit: true },
      original.body === undefined ? 'DELETE' : 'PUT',
      url,
      original.body,
      etag
    );
  },
};
