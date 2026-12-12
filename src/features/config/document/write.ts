import { writeNetwork } from '@/features/network/settings';
import { writeReplacementRules } from '@/utils/payloadReplace';
import { writeClientTools } from '@/utils/codexClientTools';
import { isMap, parseDocument } from 'yaml';
import { preserveScalarAliases, requireSettingsRoot } from './yaml';
import type { VisualConfigValues } from '@/types/visualConfig';
import { writeAccess } from '@/features/config/document/writeAccess';
import { writeObservability } from '@/features/config/document/writeObservability';
import { writeProviders } from '@/features/config/document/writeProviders';
import { writeChatGPTWeb } from '@/features/config/document/writeChatGPTWeb';
import { writeErrorPolicy } from '@/features/config/document/writeErrorPolicy';
import { writeMaintenance } from '@/features/config/document/writeMaintenance';
import { writeImages } from '@/features/config/document/writeImages';
import { writeRouting } from '@/features/config/document/writeRouting';
import { writeStreaming } from '@/features/config/document/writeStreaming';
import { writePayload } from '@/features/config/document/writePayload';
import { type WriteContext } from '@/features/config/document/writeContext';

export function writeVisualDocument(
  currentYaml: string,
  values: VisualConfigValues,
  baselineValues: VisualConfigValues,
  dirtyFields: ReadonlySet<string>,
  apiKeyOrigins?: readonly number[]
): string {
  if (dirtyFields.size === 0) return currentYaml;
  const doc = parseDocument(currentYaml, { intAsBigInt: true });
  if (doc.errors.length > 0) throw doc.errors[0];
  requireSettingsRoot(doc);
  const restoreAliases =
    currentYaml.includes('*') && currentYaml.includes('&') ? preserveScalarAliases(doc) : undefined;
  if (!isMap(doc.contents)) {
    doc.contents = doc.createNode({}) as unknown as typeof doc.contents;
  }

  if (dirtyFields.has('payloadReplaceRules'))
    writeReplacementRules(doc, values.payloadReplaceRules);
  if (dirtyFields.has('codexClientTools'))
    writeClientTools(doc, values.codexClientTools, baselineValues.codexClientTools);
  if (dirtyFields.has('videoBindingTTL'))
    doc.setIn(['video-result-auth-cache-ttl'], values.videoBindingTTL.trim());
  if (dirtyFields.has('network')) writeNetwork(doc, values.network, baselineValues.network);
  const ctx: WriteContext = {
    currentYaml,
    doc,
    values,
    baselineValues,
    dirtyFields,
    apiKeyOrigins,
  };
  writeAccess(ctx);
  writeObservability(ctx);
  writeProviders(ctx);
  writeChatGPTWeb(ctx);
  writeErrorPolicy(ctx);
  writeMaintenance(ctx);
  writeImages(ctx);
  writeRouting(ctx);
  writeStreaming(ctx);
  writePayload(ctx);
  restoreAliases?.();
  return doc.toString({ indent: 2, lineWidth: 120, minContentWidth: 0 });
}
