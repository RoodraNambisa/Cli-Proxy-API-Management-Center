import { writeNetwork } from '@/domain/network/settings';
import { writeReplacementRules } from '@/utils/payloadReplace';
import { writeClientTools } from '@/utils/codexClientTools';
import { isMap } from 'yaml';
import { parseEditableStream, serializeConfigStream } from '@/configuration/yaml/stream';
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
  const stream = parseEditableStream(currentYaml);
  const { doc, first } = stream;
  requireSettingsRoot(doc);
  const restoreAliases =
    first.includes('*') && first.includes('&') ? preserveScalarAliases(doc) : undefined;
  if (!isMap(doc.contents)) {
    const root = doc.createNode({});
    // On an explicitly empty document, comments belong to the null scalar.
    root.commentBefore = [doc.contents?.commentBefore, doc.contents?.comment]
      .filter(Boolean)
      .join('\n');
    doc.contents = root as unknown as typeof doc.contents;
  }

  if (dirtyFields.has('payloadReplaceRules'))
    writeReplacementRules(doc, values.payloadReplaceRules);
  if (dirtyFields.has('codexClientTools'))
    writeClientTools(doc, values.codexClientTools, baselineValues.codexClientTools);
  if (dirtyFields.has('videoBindingTTL'))
    doc.setIn(['video-result-auth-cache-ttl'], values.videoBindingTTL.trim());
  if (dirtyFields.has('network')) writeNetwork(doc, values.network, baselineValues.network);
  const ctx: WriteContext = {
    currentYaml: first,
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
  return serializeConfigStream(stream);
}
