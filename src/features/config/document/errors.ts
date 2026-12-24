import { parse as parseYaml } from 'yaml';
import type {
  ErrorResponseRewriteVisualEntry,
  FixedErrorCooldownScope,
  FixedErrorCooldownVisualEntry,
  NonRetryableErrorVisualEntry,
} from '@/types/visualConfig';
import { DEFAULT_VISUAL_VALUES } from '@/configuration/visualDefaults';
import { makeClientId } from '@/utils/clientId';
import {
  asRecord,
  parseStringList,
  parseIntegerStringList,
  normalizeStringListItems,
  parsePositiveIntegerString,
  parseHttpStatusCodeString,
  areStringArraysEqual,
  parseIntegerString,
} from '@/features/config/document/yaml';

function normalizeFixedErrorCooldownScope(value: unknown): FixedErrorCooldownScope {
  return value === 'auth' ? 'auth' : 'model';
}

function formatOptionalFixedErrorStatusCode(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'number' && value === 0) return '';
  if (typeof value === 'string' && value.trim() === '0') return '';
  return String(value);
}

export function parseFixedErrorCooldowns(raw: unknown): FixedErrorCooldownVisualEntry[] {
  if (!Array.isArray(raw)) return [];

  return raw.reduce<FixedErrorCooldownVisualEntry[]>((result, item) => {
    const record = asRecord(item);
    if (!record) return result;

    const statusCodeRaw = record['status-code'] ?? record.statusCode;
    const messageContainsRaw = record['message-contains'] ?? record.messageContains;
    const cooldownSecondsRaw = record['cooldown-seconds'] ?? record.cooldownSeconds;

    result.push({
      clientId: makeClientId(),
      statusCode: formatOptionalFixedErrorStatusCode(statusCodeRaw),
      messageContains:
        typeof messageContainsRaw === 'string'
          ? messageContainsRaw
          : messageContainsRaw === undefined || messageContainsRaw === null
            ? ''
            : String(messageContainsRaw),
      cooldownSeconds:
        cooldownSecondsRaw === undefined || cooldownSecondsRaw === null
          ? ''
          : String(cooldownSecondsRaw),
      scope: normalizeFixedErrorCooldownScope(record.scope),
    });
    return result;
  }, []);
}

export function areFixedErrorCooldownsEqual(
  left: FixedErrorCooldownVisualEntry[],
  right: FixedErrorCooldownVisualEntry[]
): boolean {
  if (left.length !== right.length) return false;
  return left.every((entry, index) => {
    const other = right[index];
    return (
      Boolean(other) &&
      entry.statusCode === other.statusCode &&
      entry.messageContains === other.messageContains &&
      entry.cooldownSeconds === other.cooldownSeconds &&
      entry.scope === other.scope
    );
  });
}

export function serializeFixedErrorCooldownsForYaml(
  rules: FixedErrorCooldownVisualEntry[]
): Array<Record<string, unknown>> {
  return rules.reduce<Array<Record<string, unknown>>>((result, rule) => {
    const cooldownSeconds = parsePositiveIntegerString(rule.cooldownSeconds);
    if (cooldownSeconds === null) return result;
    const statusCode = rule.statusCode.trim() ? parseHttpStatusCodeString(rule.statusCode) : null;
    if (rule.statusCode.trim() && statusCode === null) return result;
    if (statusCode === null && !rule.messageContains.trim()) return result;

    const entry: Record<string, unknown> = {
      'message-contains': rule.messageContains,
      'cooldown-seconds': cooldownSeconds,
      scope: normalizeFixedErrorCooldownScope(rule.scope),
    };
    if (statusCode !== null) {
      entry['status-code'] = statusCode;
    }

    result.push(entry);
    return result;
  }, []);
}

function formatOptionalStatusCode(value: unknown): string {
  if (value === undefined || value === null) return '';
  return String(value);
}

export function parseNonRetryableErrors(raw: unknown): NonRetryableErrorVisualEntry[] {
  if (!Array.isArray(raw)) {
    return DEFAULT_VISUAL_VALUES.nonRetryableErrors.map((rule) => ({ ...rule }));
  }

  return raw.reduce<NonRetryableErrorVisualEntry[]>((result, item) => {
    const record = asRecord(item);
    if (!record) return result;
    const statusCodeRaw = record['status-code'] ?? record.statusCode;
    const messageContainsRaw = record['message-contains'] ?? record.messageContains;

    result.push({
      clientId: makeClientId(),
      statusCode: formatOptionalStatusCode(statusCodeRaw),
      type: typeof record.type === 'string' ? record.type : String(record.type ?? ''),
      code: typeof record.code === 'string' ? record.code : String(record.code ?? ''),
      messageContains:
        typeof messageContainsRaw === 'string'
          ? messageContainsRaw
          : String(messageContainsRaw ?? ''),
    });
    return result;
  }, []);
}

function parseOptionalNonRetryableStatusCode(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed === '0') return 0;
  return parseHttpStatusCodeString(trimmed);
}

function parseOptionalResponseStatusCode(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed === '0') return 0;
  const parsed = parseHttpStatusCodeString(trimmed);
  return parsed !== null && parsed >= 400 ? parsed : null;
}

export function serializeNonRetryableErrorsForYaml(
  rules: NonRetryableErrorVisualEntry[]
): Array<Record<string, unknown>> {
  return rules.reduce<Array<Record<string, unknown>>>((result, rule) => {
    const statusCode = parseOptionalNonRetryableStatusCode(rule.statusCode);
    if (rule.statusCode.trim() && statusCode === null) return result;

    const type = rule.type.trim();
    const code = rule.code.trim();
    const messageContains = rule.messageContains.trim();
    if ((statusCode === null || statusCode === 0) && !type && !code && !messageContains) {
      return result;
    }

    const entry: Record<string, unknown> = {};
    if (statusCode !== null && statusCode !== 0) entry['status-code'] = statusCode;
    if (type) entry.type = type;
    if (code) entry.code = code;
    if (messageContains) entry['message-contains'] = messageContains;
    result.push(entry);
    return result;
  }, []);
}

export function areNonRetryableErrorsEqual(
  left: NonRetryableErrorVisualEntry[],
  right: NonRetryableErrorVisualEntry[]
): boolean {
  if (left.length !== right.length) return false;
  return left.every((entry, index) => {
    const other = right[index];
    return (
      Boolean(other) &&
      entry.statusCode === other.statusCode &&
      entry.type === other.type &&
      entry.code === other.code &&
      entry.messageContains === other.messageContains
    );
  });
}

export function parseErrorResponseRewrites(raw: unknown): ErrorResponseRewriteVisualEntry[] {
  if (!Array.isArray(raw)) return [];

  return raw.reduce<ErrorResponseRewriteVisualEntry[]>((result, item) => {
    const record = asRecord(item);
    if (!record) return result;
    const responseBodyKey = Object.prototype.hasOwnProperty.call(record, 'response-body')
      ? 'response-body'
      : Object.prototype.hasOwnProperty.call(record, 'responseBody')
        ? 'responseBody'
        : null;
    const responseBody = responseBodyKey ? record[responseBodyKey] : undefined;

    result.push({
      clientId: makeClientId(),
      sources: normalizeStringListItems(
        parseStringList(record.sources).map((source) => source.toLowerCase())
      ),
      authPriorities: normalizeStringListItems(
        parseIntegerStringList(record['auth-priorities'] ?? record.authPriorities)
      ),
      statusCode: formatOptionalStatusCode(record['status-code'] ?? record.statusCode),
      messageContains: String(record['message-contains'] ?? record.messageContains ?? ''),
      responseStatusCode: formatOptionalStatusCode(
        record['response-status-code'] ?? record.responseStatusCode
      ),
      responseBodyEnabled: responseBodyKey !== null,
      responseBody: responseBodyKey === null ? '{}' : stringifyJsonForEditor(responseBody ?? null),
    });
    return result;
  }, []);
}

function stringifyJsonForEditor(value: unknown, depth = 0): string {
  if (value === null) return 'null';
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'null';
  if (typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    const indent = '  '.repeat(depth);
    const childIndent = '  '.repeat(depth + 1);
    const items = value.map(
      (item) => `${childIndent}${stringifyJsonForEditor(item ?? null, depth + 1)}`
    );
    return `[\n${items.join(',\n')}\n${indent}]`;
  }

  const record = asRecord(value);
  if (!record) return 'null';
  const entries = Object.entries(record).filter(
    ([, item]) => item !== undefined && typeof item !== 'function' && typeof item !== 'symbol'
  );
  if (entries.length === 0) return '{}';
  const indent = '  '.repeat(depth);
  const childIndent = '  '.repeat(depth + 1);
  const fields = entries.map(
    ([key, item]) =>
      `${childIndent}${JSON.stringify(key)}: ${stringifyJsonForEditor(item, depth + 1)}`
  );
  return `{\n${fields.join(',\n')}\n${indent}}`;
}

export function parseJsonObject(value: string): Record<string, unknown> | null {
  try {
    // Keep JSON syntax strict, then reparse integers as BigInt so YAML saves do not round them.
    const strictParsed: unknown = JSON.parse(value);
    if (!asRecord(strictParsed)) return null;
    const preciseParsed: unknown = parseYaml(value, {
      schema: 'json',
      intAsBigInt: true,
    });
    return asRecord(preciseParsed);
  } catch {
    return null;
  }
}

export function serializeErrorResponseRewritesForYaml(
  rules: ErrorResponseRewriteVisualEntry[]
): Array<Record<string, unknown>> {
  return rules.reduce<Array<Record<string, unknown>>>((result, rule) => {
    const sources = normalizeStringListItems(
      (rule.sources ?? []).map((source) => source.toLowerCase())
    );
    const authPriorities = (rule.authPriorities ?? []).reduce<number[]>((list, item) => {
      const parsed = parseIntegerString(item);
      if (parsed !== null) list.push(parsed);
      return list;
    }, []);
    const statusCode = parseOptionalNonRetryableStatusCode(rule.statusCode);
    const responseStatusCode = parseOptionalResponseStatusCode(rule.responseStatusCode);
    const messageContains = rule.messageContains.trim();
    const responseBody = rule.responseBodyEnabled ? parseJsonObject(rule.responseBody) : null;
    if (rule.statusCode.trim() && statusCode === null) return result;
    if (rule.responseStatusCode.trim() && responseStatusCode === null) return result;
    if ((statusCode === null || statusCode === 0) && !messageContains) return result;
    if ((responseStatusCode === null || responseStatusCode === 0) && !rule.responseBodyEnabled) {
      return result;
    }
    if (rule.responseBodyEnabled && responseBody === null) return result;

    const entry: Record<string, unknown> = {};
    if (sources.length > 0) entry.sources = sources;
    if (authPriorities.length > 0) {
      entry['auth-priorities'] = Array.from(new Set(authPriorities));
    }
    if (statusCode !== null && statusCode !== 0) entry['status-code'] = statusCode;
    if (messageContains) entry['message-contains'] = messageContains;
    if (responseStatusCode !== null && responseStatusCode !== 0) {
      entry['response-status-code'] = responseStatusCode;
    }
    if (rule.responseBodyEnabled) entry['response-body'] = responseBody;
    result.push(entry);
    return result;
  }, []);
}

export function areErrorResponseRewritesEqual(
  left: ErrorResponseRewriteVisualEntry[],
  right: ErrorResponseRewriteVisualEntry[]
): boolean {
  if (left.length !== right.length) return false;
  return left.every((entry, index) => {
    const other = right[index];
    return (
      Boolean(other) &&
      areStringArraysEqual(entry.sources ?? [], other.sources ?? []) &&
      areStringArraysEqual(entry.authPriorities ?? [], other.authPriorities ?? []) &&
      entry.statusCode === other.statusCode &&
      entry.messageContains === other.messageContains &&
      entry.responseStatusCode === other.responseStatusCode &&
      entry.responseBodyEnabled === other.responseBodyEnabled &&
      entry.responseBody === other.responseBody
    );
  });
}
