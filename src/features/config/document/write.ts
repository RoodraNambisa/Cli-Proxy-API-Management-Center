import { writeNetwork } from '@/features/network/settings';
import { writeReplacementRules } from '@/utils/payloadReplace';
import { writeClientTools } from '@/utils/codexClientTools';
import { writeGrokConfig } from '@/utils/grokConfig';
import { isMap, parseDocument } from 'yaml';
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
  dirtyFields: ReadonlySet<string>
): string {
  const doc = parseDocument(currentYaml, { intAsBigInt: true });
  if (doc.errors.length > 0) return currentYaml;
  if (!isMap(doc.contents)) {
    doc.contents = doc.createNode({}) as unknown as typeof doc.contents;
  }

  if (dirtyFields.has('payloadReplaceRules')) {
    writeReplacementRules(doc, values.payloadReplaceRules);
    if (dirtyFields.size === 1) {
      return doc.toString({ indent: 2, lineWidth: 120, minContentWidth: 0 });
    }
  }
  if (dirtyFields.has('codexClientTools')) {
    writeClientTools(doc, values.codexClientTools, baselineValues.codexClientTools);
    if (dirtyFields.size === 1) {
      return doc.toString({ indent: 2, lineWidth: 120, minContentWidth: 0 });
    }
  }
  if (dirtyFields.has('videoBindingTTL')) {
    doc.setIn(['video-result-auth-cache-ttl'], values.videoBindingTTL.trim());
    if (dirtyFields.size === 1)
      return doc.toString({ indent: 2, lineWidth: 120, minContentWidth: 0 });
  }
  if (dirtyFields.has('network')) {
    writeNetwork(doc, values.network, baselineValues.network);
    if (dirtyFields.size === 1)
      return doc.toString({ indent: 2, lineWidth: 120, minContentWidth: 0 });
  }
  if (dirtyFields.size === 1 && dirtyFields.has('grok')) {
    writeGrokConfig(doc, values.grok, baselineValues.grok);
    return doc.toString({ indent: 2, lineWidth: 120, minContentWidth: 0 });
  }
  const ctx: WriteContext = { currentYaml, doc, values, baselineValues, dirtyFields };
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
  return doc.toString({ indent: 2, lineWidth: 120, minContentWidth: 0 });
}
