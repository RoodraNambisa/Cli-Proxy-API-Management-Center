import { docHas, ensureMapInDoc, deleteIfMapEmpty } from '@/features/config/document/yaml';
import {
  serializePayloadRulesForYaml,
  serializePayloadFilterRulesForYaml,
  serializeRawPayloadRulesForYaml,
} from '@/features/config/document/payload';
import { type WriteContext } from '@/features/config/document/writeContext';

export function writePayload({ doc, values }: WriteContext) {
  if (
    docHas(doc, ['payload']) ||
    values.payloadDefaultRules.length > 0 ||
    values.payloadDefaultRawRules.length > 0 ||
    values.payloadOverrideRules.length > 0 ||
    values.payloadOverrideRawRules.length > 0 ||
    values.payloadFilterRules.length > 0
  ) {
    ensureMapInDoc(doc, ['payload']);
    if (values.payloadDefaultRules.length > 0) {
      doc.setIn(['payload', 'default'], serializePayloadRulesForYaml(values.payloadDefaultRules));
    } else if (docHas(doc, ['payload', 'default'])) {
      doc.deleteIn(['payload', 'default']);
    }
    if (values.payloadDefaultRawRules.length > 0) {
      doc.setIn(
        ['payload', 'default-raw'],
        serializeRawPayloadRulesForYaml(values.payloadDefaultRawRules)
      );
    } else if (docHas(doc, ['payload', 'default-raw'])) {
      doc.deleteIn(['payload', 'default-raw']);
    }
    if (values.payloadOverrideRules.length > 0) {
      doc.setIn(['payload', 'override'], serializePayloadRulesForYaml(values.payloadOverrideRules));
    } else if (docHas(doc, ['payload', 'override'])) {
      doc.deleteIn(['payload', 'override']);
    }
    if (values.payloadOverrideRawRules.length > 0) {
      doc.setIn(
        ['payload', 'override-raw'],
        serializeRawPayloadRulesForYaml(values.payloadOverrideRawRules)
      );
    } else if (docHas(doc, ['payload', 'override-raw'])) {
      doc.deleteIn(['payload', 'override-raw']);
    }
    if (values.payloadFilterRules.length > 0) {
      doc.setIn(
        ['payload', 'filter'],
        serializePayloadFilterRulesForYaml(values.payloadFilterRules)
      );
    } else if (docHas(doc, ['payload', 'filter'])) {
      doc.deleteIn(['payload', 'filter']);
    }
    deleteIfMapEmpty(doc, ['payload']);
  }
}
