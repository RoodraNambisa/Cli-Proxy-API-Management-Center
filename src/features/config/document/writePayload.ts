import { docHas, ensureMapInDoc, deleteIfMapEmpty } from '@/features/config/document/yaml';
import {
  serializePayloadRulesForYaml,
  serializePayloadFilterRulesForYaml,
  serializeRawPayloadRulesForYaml,
} from '@/features/config/document/payload';
import { type WriteContext } from '@/features/config/document/writeContext';

export function writePayload({ doc, values, dirtyFields }: WriteContext) {
  const groups = [
    [
      'payloadDefaultRules',
      'default',
      () => serializePayloadRulesForYaml(values.payloadDefaultRules),
    ],
    [
      'payloadDefaultRawRules',
      'default-raw',
      () => serializeRawPayloadRulesForYaml(values.payloadDefaultRawRules),
    ],
    [
      'payloadOverrideRules',
      'override',
      () => serializePayloadRulesForYaml(values.payloadOverrideRules),
    ],
    [
      'payloadOverrideRawRules',
      'override-raw',
      () => serializeRawPayloadRulesForYaml(values.payloadOverrideRawRules),
    ],
    [
      'payloadFilterRules',
      'filter',
      () => serializePayloadFilterRulesForYaml(values.payloadFilterRules),
    ],
  ] as const;

  for (const [field, key, serialize] of groups) {
    if (!dirtyFields.has(field)) continue;
    if (values[field].length > 0) {
      ensureMapInDoc(doc, ['payload']);
      doc.setIn(['payload', key], serialize());
    } else if (docHas(doc, ['payload', key])) {
      doc.deleteIn(['payload', key]);
      deleteIfMapEmpty(doc, ['payload']);
    }
  }
}
