import { isAlias, isMap, isNode, isScalar, isSeq, type Document } from 'yaml';
import i18n from '@/i18n';
import { captureLimits, readCaptureValues, requireValidCaptureValues } from './requestCapture';

const capture = 'remote-management.request-capture';
const retention = 'request-log-retention';

// The server resolves aliases in keys as well as values. YAMLMap.get only handles
// literal keys. Check direct entries first, then merged mappings in source order.
function policyField(doc: Document, root: unknown, name: string): unknown {
  const resolve = (node: unknown) => (isAlias(node) ? node.resolve(doc) : node);
  const pending = [root];
  while (pending.length) {
    const map = resolve(pending.pop());
    if (!isMap(map)) continue;
    for (const { key, value } of map.items) {
      const field = resolve(key);
      if (!isScalar(field)) continue;
      const text =
        field.tag === 'tag:yaml.org,2002:binary' && ArrayBuffer.isView(field.value)
          ? new TextDecoder().decode(field.value)
          : field.value;
      if (text === name) return resolve(value);
      if (
        isScalar(key) &&
        key.source === '<<' &&
        (key.tag ? key.tag === 'tag:yaml.org,2002:merge' : key.type === 'PLAIN')
      ) {
        const source = resolve(value);
        if (isSeq(source)) {
          for (let i = source.items.length - 1; i >= 0; i--) pending.push(source.items[i]);
        } else pending.push(source);
      }
    }
  }
}

export function logPolicyNode(doc: Document, path: string) {
  let node: unknown = doc.contents;
  for (const key of path.split('.')) {
    node = policyField(doc, node, key);
    if (node === undefined) break;
  }
  return node;
}

function scalarSource(node: unknown, type: 'int' | 'bool') {
  if (!isScalar(node)) return undefined;
  if (node.tag ? node.tag !== 'tag:yaml.org,2002:' + type : node.type !== 'PLAIN') return undefined;
  return node.source;
}

// yaml.v3 resolves grouped digits and legacy octal integers even without a 1.1 directive.
// A JS number alone cannot distinguish an integer from 1.0, 1e2 or an explicit !!float.
export function readLogInteger(doc: Document, path: string) {
  const node = logPolicyNode(doc, path);
  if (node === undefined) return undefined;
  const raw = scalarSource(node, 'int');
  if (!raw || !/^[+-]?\d/.test(raw)) return null;
  const digits = raw.replace(/^[+-]/, '').replace(/_/g, '');
  if (!/^(?:0|[1-9]\d*|0[0-7]+|0o[0-7]+|0b[01]+|0x[\da-f]+)$/i.test(digits)) return null;
  const magnitude = /^0[0-7]+$/.test(digits) ? parseInt(digits, 8) : Number(digits);
  return raw.startsWith('-') ? -magnitude : magnitude;
}

export function validateLogPolicyYaml(doc: Document, previous?: Document) {
  // Keep opaque settings on older servers editable. Check effective values and explicit
  // overrides, including changes of scalar type that disappear during conversion to JS.
  function changed(path: string) {
    const next = logPolicyNode(doc, path);
    const before = previous && logPolicyNode(previous, path);
    if (next === before) return false;
    if (!previous || !isNode(next) || !isNode(before)) return true;
    const keys = path.split('.');
    if (doc.hasIn(keys) !== previous.hasIn(keys)) return true;
    if (isScalar(next) && isScalar(before)) {
      return next.tag !== before.tag || next.type !== before.type || next.source !== before.source;
    }
    return JSON.stringify(next.toJS(doc)) !== JSON.stringify(before.toJS(previous));
  }

  function requireBoolean(path: string) {
    const node = logPolicyNode(doc, path);
    if (node === undefined) return;
    const raw = scalarSource(node, 'bool');
    if (!raw || !/^(?:true|True|TRUE|false|False|FALSE)$/.test(raw)) {
      throw new Error(path + ' · true / false');
    }
  }

  function integer(path: string, max?: number) {
    const value = readLogInteger(doc, path);
    if (value === undefined) return;
    if (
      value === null ||
      !Number.isSafeInteger(value) ||
      value < 0 ||
      (max !== undefined && value > max)
    ) {
      const key = max === undefined ? 'non_negative_integer' : 'integer_range_0_36500';
      throw new Error(path + ' · ' + i18n.t('config_management.visual.validation.' + key));
    }
    return value;
  }

  for (const path of [capture, retention]) {
    const node = logPolicyNode(doc, path);
    if (node !== undefined && !isMap(node) && changed(path)) {
      throw new Error(path + ' · YAML { … }');
    }
  }

  const needsCapture =
    changed(capture + '.allowed') || captureLimits.some(({ key }) => changed(capture + '.' + key));
  if (needsCapture) {
    requireBoolean(capture + '.allowed');
    const limits: Record<string, number | undefined> = {};
    for (const { key } of captureLimits) limits[key] = integer(capture + '.' + key);
    requireValidCaptureValues(readCaptureValues(limits));
  }

  const needsErrors = changed('request-error-log');
  if (needsErrors) requireBoolean('request-error-log');
  const needsRetention = changed(retention + '.days') || changed(retention + '.max-total-size-mb');
  if (needsRetention) {
    integer(retention + '.days', 36_500);
    integer(retention + '.max-total-size-mb');
  }
  return { needsCapture, needsLogPolicy: needsErrors || needsRetention };
}
