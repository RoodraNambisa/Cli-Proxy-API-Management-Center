import { isAlias, isMap, type Document } from 'yaml';
import type { PayloadModelEntry } from '@/types/visualConfig';
import { detachErrorRuleAliases, readMergedYamlField } from './requestScopedErrorsYaml';

type Raw = Record<string, unknown>;
export type ReplaceRole = 'system' | 'developer' | 'user' | 'paths';
export type ReplacementStep = { id: string; regex: boolean; source: string; replacement: string };
export type ReplacementRule = {
  id: string;
  models: (PayloadModelEntry & { extra?: Raw })[];
  role: ReplaceRole;
  all: boolean;
  positions: string;
  paths: string;
  steps: ReplacementStep[];
  extra?: Raw;
  targetExtra?: Raw;
};

const record = (value: unknown): Raw => {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid payload.replace mapping');
  return value as Raw;
};
const list = (value: unknown): unknown[] => {
  if (!Array.isArray(value)) throw new Error('Invalid payload.replace list');
  return value;
};
const text = (value: unknown): string => {
  if (typeof value !== 'string') throw new Error('Invalid payload.replace string');
  return value;
};

export function readReplacementRules(value: unknown): ReplacementRule[] {
  if (value == null) return [];
  return list(value).map((raw, index) => {
    const { models, target, replacements, ...extra } = record(raw);
    const { role, all, positions, paths, ...targetExtra } = record(target);
    if (paths != null && (role || all || (positions != null && list(positions).length)))
      throw new Error('Conflicting payload.replace selectors');
    if (paths == null && !['system', 'developer', 'user'].includes(text(role)))
      throw new Error('Invalid payload.replace role');
    if (all != null && typeof all !== 'boolean')
      throw new Error('Invalid payload.replace target.all');
    const numbers = list(positions ?? []);
    if (numbers.some((n) => !Number.isSafeInteger(n)) || (all && numbers.length))
      throw new Error('Invalid payload.replace positions');
    return {
      id: 'rule-' + index,
      extra,
      targetExtra,
      models: list(models).map((model, i) => {
        const { name, protocol, 'from-protocol': fromProtocol, ...extra } = record(model);
        return {
          id: 'model-' + i,
          name: text(name),
          protocol: text(protocol ?? ''),
          fromProtocol: text(fromProtocol ?? ''),
          extra,
        };
      }),
      role: paths != null ? 'paths' : (role as ReplaceRole),
      all: all === true,
      positions: numbers.join(', '),
      paths: list(paths ?? [])
        .map(text)
        .join('\n'),
      steps: list(replacements).map((item, i) => {
        const entry = record(item);
        const keys = Object.keys(entry);
        const regex = keys.length === 2 && keys.includes('pattern') && keys.includes('replacement');
        if (!regex && keys.length !== 1) throw new Error('Invalid payload.replace replacement');
        return {
          id: 'step-' + i,
          regex,
          source: regex ? text(entry.pattern) : keys[0],
          replacement: text(entry[regex ? 'replacement' : keys[0]]),
        };
      }),
    };
  });
}

const pathLines = (paths: string) =>
  paths
    .split('\n')
    .map((path) => path.trim())
    .filter(Boolean);
const positionsOf = (value: string) => value.trim().split(/[\s,，]+/);
export function invalidReplacement(rule: ReplacementRule) {
  return (
    !rule.models.length ||
    rule.models.some((model) => !model.name.trim()) ||
    !rule.steps.length ||
    rule.steps.some((step) => !step.source) ||
    (rule.role === 'paths'
      ? !pathLines(rule.paths).length
      : !rule.all &&
        positionsOf(rule.positions).some(
          (pos) => !/^[1-9]\d*$/.test(pos) || !Number.isSafeInteger(Number(pos))
        ))
  );
}

export function serializeReplacementRules(rules: ReplacementRule[]) {
  return rules.map((rule) => ({
    ...rule.extra,
    models: rule.models.map((model) => ({
      ...model.extra,
      name: model.name.trim(),
      ...(model.protocol ? { protocol: model.protocol } : {}),
      ...(model.fromProtocol ? { 'from-protocol': model.fromProtocol } : {}),
    })),
    target: {
      ...rule.targetExtra,
      ...(rule.role === 'paths'
        ? { paths: pathLines(rule.paths) }
        : {
            role: rule.role,
            ...(rule.all ? { all: true } : { positions: positionsOf(rule.positions).map(Number) }),
          }),
    },
    replacements: rule.steps.map((step) =>
      step.regex
        ? { pattern: step.source, replacement: step.replacement }
        : { [step.source]: step.replacement }
    ),
  }));
}

export function writeReplacementRules(doc: Document, rules: ReplacementRule[]) {
  if (rules.some(invalidReplacement)) throw new Error('Invalid payload.replace');
  const payload = doc.get('payload', true);
  detachErrorRuleAliases(doc, payload);
  if (isAlias(payload) || !isMap(payload) || payload.has('<<')) {
    const inherited = readMergedYamlField(doc, ['payload']);
    doc.set('payload', doc.createNode(inherited ?? {}));
  }
  const path = ['payload', 'replace'];
  detachErrorRuleAliases(doc, doc.getIn(path, true));
  if (rules.length) doc.setIn(path, serializeReplacementRules(rules));
  else {
    doc.deleteIn(path);
    const node = doc.get('payload', true);
    if (isMap(node) && node.items.length === 0) doc.delete('payload');
  }
}
