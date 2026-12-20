import { isMap, isScalar, isSeq } from 'yaml';
import {
  areStringArraysEqual,
  deleteIfMapEmpty,
  ensureMapInDoc,
  normalizeStringListItems,
  setIntFromStringInDoc,
  setNumberFromStringInDoc,
  setStringInDoc,
  type YamlDocument,
  type YamlPath,
} from '@/features/config/document/yaml';
import type { WriteContext } from '@/features/config/document/writeContext';
import type { NativeImageEndpointVisualConfig } from '@/types/visualConfig';

// Only migrate aliases of an edited field. Renaming the key in place keeps
// the original pair, including its position, comments and any nested options.
function fieldPath(doc: YamlDocument, parent: YamlPath, key: string, ...aliases: string[]) {
  const map = doc.getIn(parent, true);
  if (!isMap(map)) {
    ensureMapInDoc(doc, parent);
  } else {
    for (const alias of aliases) {
      const pair = map.items.find((item) => isScalar(item.key) && item.key.value === alias);
      if (!pair || !isScalar(pair.key)) continue;
      if (map.has(key)) map.delete(alias);
      else pair.key.value = key;
    }
  }
  return [...parent, key];
}

function writeList(doc: YamlDocument, path: YamlPath, values: string[]) {
  const items = normalizeStringListItems(values);
  const node = doc.getIn(path);
  if (!isSeq(node)) {
    doc.setIn(path, items);
    return;
  }
  // Preserve flow style and comments on the existing sequence.
  items.forEach((value, index) => node.set(index, value));
  node.items.length = items.length;
}

function writeNativeEndpoint(
  doc: YamlDocument,
  path: YamlPath,
  next: NativeImageEndpointVisualConfig,
  before: NativeImageEndpointVisualConfig
) {
  if (next === before) return;
  const field = (key: string, ...aliases: string[]) => fieldPath(doc, path, key, ...aliases);
  if (next.enabled !== before.enabled) doc.setIn(field('enabled'), next.enabled);
  if (!areStringArraysEqual(next.models, before.models))
    writeList(doc, field('models'), next.models);
  if (!areStringArraysEqual(next.paramRules, before.paramRules)) {
    writeList(doc, field('param-rules', 'paramRules'), next.paramRules);
  }
  if (next.unsupportedModelStatusCode !== before.unsupportedModelStatusCode) {
    setIntFromStringInDoc(
      doc,
      field('unsupported-model-status-code', 'unsupportedModelStatusCode'),
      next.unsupportedModelStatusCode
    );
    deleteIfMapEmpty(doc, path);
  }
  if (next.unsupportedModelMessage !== before.unsupportedModelMessage) {
    setStringInDoc(
      doc,
      field('unsupported-model-message', 'unsupportedModelMessage'),
      next.unsupportedModelMessage
    );
    deleteIfMapEmpty(doc, path);
  }
}

function writeOutputFormats({ doc, values, baselineValues }: WriteContext, path: YamlPath) {
  const previous = baselineValues.chatgptWebModelOutputFormats;
  const next = values.chatgptWebModelOutputFormats;
  const existing = doc.getIn(path);
  const names = new Map<string, string>();
  if (isMap(existing)) {
    for (const pair of existing.items) {
      const name = String(pair.key);
      names.set(name.trim().toLowerCase(), name);
    }
  }
  for (const key of Object.keys(previous)) {
    if (Object.prototype.hasOwnProperty.call(next, key)) continue;
    const name = names.get(key);
    if (name !== undefined) doc.deleteIn([...path, name]);
  }
  for (const [model, formats] of Object.entries(next)) {
    if (
      Object.prototype.hasOwnProperty.call(previous, model) &&
      areStringArraysEqual(previous[model], formats)
    )
      continue;
    ensureMapInDoc(doc, path);
    writeList(doc, [...path, names.get(model) ?? model], formats);
  }
  deleteIfMapEmpty(doc, path);
}

export function writeImages(context: WriteContext) {
  const { doc, values, baselineValues, dirtyFields } = context;
  const root = ['images'];
  let touched = false;
  let webPath: YamlPath | undefined;
  function image(key: string, ...aliases: string[]) {
    touched = true;
    return fieldPath(doc, root, key, ...aliases);
  }
  function web(key: string, ...aliases: string[]) {
    // Move an old Web section as a whole so its untouched siblings stay visible.
    webPath ??= doc.hasIn(['images', 'chatgpt-web'])
      ? ['images', 'chatgpt-web']
      : image('chatgpt-web', 'chatgptWeb');
    return fieldPath(doc, webPath, key, ...aliases);
  }

  writeImageDefaults(context, image);
  writeWebImageModels(context, web);
  writeWebImageOutput(context, web);
  writeWebImageCapacity(context, web);
  if (dirtyFields.has('images.native')) {
    const native = image('native');
    ensureMapInDoc(doc, native);
    for (const key of ['generations', 'edits'] as const) {
      writeNativeEndpoint(
        doc,
        [...native, key],
        values.images.native[key],
        baselineValues.images.native[key]
      );
    }
    deleteIfMapEmpty(doc, native);
  }
  if (webPath) deleteIfMapEmpty(doc, webPath);
  if (touched || webPath) deleteIfMapEmpty(doc, root);
}

type ImageFieldPath = (key: string, ...aliases: string[]) => YamlPath;

function writeImageDefaults(context: WriteContext, image: ImageFieldPath) {
  const { doc, values, dirtyFields } = context;
  if (dirtyFields.has('images.codexModel')) {
    setStringInDoc(doc, image('codex-model', 'codexModel'), values.images.codexModel);
  }
  if (dirtyFields.has('images.codexRequestTimeoutSeconds')) {
    setIntFromStringInDoc(
      doc,
      image('codex-request-timeout-seconds', 'codexRequestTimeoutSeconds'),
      values.images.codexRequestTimeoutSeconds
    );
  }
  if (dirtyFields.has('images.imageModel')) {
    setStringInDoc(doc, image('image-model', 'imageModel'), values.images.imageModel);
  }
  if (dirtyFields.has('images.imageModels')) {
    writeList(doc, image('image-models', 'imageModels'), values.images.imageModels);
  }
  if (dirtyFields.has('images.enableFreePlanImageModel')) {
    doc.setIn(
      image('enable-free-plan-image-model', 'enableFreePlanImageModel'),
      values.images.enableFreePlanImageModel
    );
  }
  if (dirtyFields.has('images.enableNAggregation')) {
    doc.setIn(
      image('enable-n-aggregation', 'enableNAggregation'),
      values.images.enableNAggregation
    );
  }
  if (dirtyFields.has('images.enableStreamFlush')) {
    doc.setIn(image('enable-stream-flush', 'enableStreamFlush'), values.images.enableStreamFlush);
  }
  if (dirtyFields.has('images.overrideResponseFormatUrl')) {
    doc.setIn(
      image(
        'override-response-format-url',
        'overrideResponseFormatUrl',
        'overrideResponseFormatURL'
      ),
      values.images.overrideResponseFormatUrl
    );
  }
  if (dirtyFields.has('images.responseFormatUrlDataUrl')) {
    doc.setIn(
      image('response-format-url-data-url', 'responseFormatUrlDataUrl', 'responseFormatURLDataURL'),
      values.images.responseFormatUrlDataUrl
    );
  }
  if (dirtyFields.has('images.overrideTransparentBackground')) {
    doc.setIn(
      image('override-transparent-background', 'overrideTransparentBackground'),
      values.images.overrideTransparentBackground
    );
  }
  if (dirtyFields.has('images.overrideInputFidelity')) {
    doc.setIn(
      image('override-input-fidelity', 'overrideInputFidelity'),
      values.images.overrideInputFidelity
    );
  }
  if (dirtyFields.has('images.unsupportedStatusCode')) {
    setIntFromStringInDoc(
      doc,
      image('unsupported-status-code', 'unsupportedStatusCode'),
      values.images.unsupportedStatusCode
    );
  }
  if (dirtyFields.has('images.streamFlushIntervalMs')) {
    setIntFromStringInDoc(
      doc,
      image('stream-flush-interval-ms', 'streamFlushIntervalMs', 'streamFlushIntervalMS'),
      values.images.streamFlushIntervalMs
    );
  }
  if (dirtyFields.has('images.streamFlushMinBytes')) {
    setIntFromStringInDoc(
      doc,
      image('stream-flush-min-bytes', 'streamFlushMinBytes'),
      values.images.streamFlushMinBytes
    );
  }
}

function writeWebImageModels(context: WriteContext, web: ImageFieldPath) {
  const { doc, values, dirtyFields } = context;
  if (dirtyFields.has('chatgptWebModelOutputFormats')) {
    writeOutputFormats(context, web('model-output-formats'));
  }
  if (dirtyFields.has('chatgptWebImageModels')) {
    writeList(doc, web('image-models', 'imageModels'), values.chatgptWebImageModels);
  }
  if (dirtyFields.has('chatgptWebImageUpstreamModel')) {
    setStringInDoc(
      doc,
      web('upstream-model', 'upstreamModel'),
      values.chatgptWebImageUpstreamModel
    );
  }
  if (dirtyFields.has('chatgptWebImageReasoningMode')) {
    setStringInDoc(
      doc,
      web('reasoning-mode', 'reasoningMode'),
      values.chatgptWebImageReasoningMode.trim().toLowerCase() || 'auto'
    );
  }
  if (dirtyFields.has('chatgptWebIgnoreUnsupportedImageParams')) {
    doc.setIn(
      web('ignore-unsupported-params', 'ignoreUnsupportedParams'),
      values.chatgptWebIgnoreUnsupportedImageParams
    );
  }
  if (dirtyFields.has('chatgptWebSanitizeErrorResponses')) {
    doc.setIn(
      web('sanitize-error-responses', 'sanitizeErrorResponses'),
      values.chatgptWebSanitizeErrorResponses
    );
  }
  if (dirtyFields.has('chatgptWebAutoCleanupLibraryOnFull')) {
    doc.setIn(
      web('auto-cleanup-library-on-full', 'autoCleanupLibraryOnFull'),
      values.chatgptWebAutoCleanupLibraryOnFull
    );
  }
  if (dirtyFields.has('chatgptWebNormalizeMismatchedImageMime')) {
    doc.setIn(
      web('normalize-mismatched-image-mime', 'normalizeMismatchedImageMime'),
      values.chatgptWebNormalizeMismatchedImageMime
    );
  }
  if (dirtyFields.has('chatgptWebRemoteImageUrlEnabled')) {
    doc.setIn(
      web('remote-image-url-enabled', 'remoteImageUrlEnabled'),
      values.chatgptWebRemoteImageUrlEnabled
    );
  }
  if (dirtyFields.has('chatgptWebRemoteImageUrlDownloadMode')) {
    setStringInDoc(
      doc,
      web('remote-image-url-download-mode', 'remoteImageUrlDownloadMode'),
      values.chatgptWebRemoteImageUrlDownloadMode
    );
  }
  if (dirtyFields.has('chatgptWebNormalizeRemoteImageMime')) {
    doc.setIn(
      web('normalize-remote-image-mime', 'normalizeRemoteImageMime'),
      values.chatgptWebNormalizeRemoteImageMime
    );
  }
}

function writeWebImageOutput(context: WriteContext, web: ImageFieldPath) {
  const { doc, values, dirtyFields } = context;
  if (dirtyFields.has('chatgptWebAdaptSizeToAspectRatio')) {
    doc.setIn(
      web('adapt-size-to-aspect-ratio', 'adaptSizeToAspectRatio'),
      values.chatgptWebAdaptSizeToAspectRatio
    );
  }
  if (dirtyFields.has('chatgptWebStrictSize')) {
    doc.setIn(web('strict-size', 'strictSize'), values.chatgptWebStrictSize);
  }
  if (dirtyFields.has('chatgptWebGIFAllowAspectRatioMismatch')) {
    doc.setIn(
      web('gif-allow-aspect-ratio-mismatch', 'gifAllowAspectRatioMismatch'),
      values.chatgptWebGIFAllowAspectRatioMismatch
    );
  }
  if (dirtyFields.has('chatgptWebGIFAspectRatioMaxErrorPercent')) {
    setNumberFromStringInDoc(
      doc,
      web('gif-aspect-ratio-max-error-percent', 'gifAspectRatioMaxErrorPercent'),
      values.chatgptWebGIFAspectRatioMaxErrorPercent
    );
  }
  if (dirtyFields.has('chatgptWebAspectRatioMaxErrorPercent')) {
    setNumberFromStringInDoc(
      doc,
      web('aspect-ratio-max-error-percent', 'aspectRatioMaxErrorPercent'),
      values.chatgptWebAspectRatioMaxErrorPercent
    );
  }
  if (dirtyFields.has('chatgptWebResizeToRequestedSize')) {
    doc.setIn(
      web('resize-to-requested-size', 'resizeToRequestedSize'),
      values.chatgptWebResizeToRequestedSize
    );
  }
  if (dirtyFields.has('chatgptWebResizeFilter')) {
    setStringInDoc(doc, web('resize-filter', 'resizeFilter'), values.chatgptWebResizeFilter);
  }
  if (dirtyFields.has('chatgptWebMaxResizeEdgePixels')) {
    setIntFromStringInDoc(
      doc,
      web('max-resize-edge-pixels', 'maxResizeEdgePixels'),
      values.chatgptWebMaxResizeEdgePixels
    );
  }
  if (dirtyFields.has('chatgptWebMaxImageResponseMegabytes')) {
    setIntFromStringInDoc(
      doc,
      web('max-image-response-megabytes', 'maxImageResponseMegabytes'),
      values.chatgptWebMaxImageResponseMegabytes
    );
  }
  if (dirtyFields.has('chatgptWebMaxN')) {
    setIntFromStringInDoc(doc, web('max-n', 'maxN'), values.chatgptWebMaxN);
  }
  if (dirtyFields.has('chatgptWebNAggregationMaxRetries')) {
    setIntFromStringInDoc(
      doc,
      web('n-aggregation-max-retries'),
      values.chatgptWebNAggregationMaxRetries
    );
  }
  if (dirtyFields.has('chatgptWebNAggregationReturnPartial')) {
    doc.setIn(web('n-aggregation-return-partial'), values.chatgptWebNAggregationReturnPartial);
  }
  if (dirtyFields.has('chatgptWebNAggregationConcurrency')) {
    setIntFromStringInDoc(
      doc,
      web('n-aggregation-concurrency'),
      values.chatgptWebNAggregationConcurrency
    );
  }
}

function writeWebImageCapacity(context: WriteContext, web: ImageFieldPath) {
  const { doc, values, dirtyFields } = context;
  if (dirtyFields.has('chatgptWebImageMaxInFlight')) {
    setIntFromStringInDoc(
      doc,
      web('max-in-flight', 'maxInFlight'),
      values.chatgptWebImageMaxInFlight
    );
  }
  if (dirtyFields.has('chatgptWebImageAdmissionQueueSize')) {
    setIntFromStringInDoc(
      doc,
      web('admission-queue-size', 'admissionQueueSize'),
      values.chatgptWebImageAdmissionQueueSize
    );
  }
  if (dirtyFields.has('chatgptWebImageAdmissionWaitMilliseconds')) {
    setIntFromStringInDoc(
      doc,
      web('admission-wait-milliseconds', 'admissionWaitMilliseconds'),
      values.chatgptWebImageAdmissionWaitMilliseconds
    );
  }
  if (dirtyFields.has('chatgptWebImageMaxFinalizers')) {
    setIntFromStringInDoc(
      doc,
      web('max-finalizers', 'maxFinalizers'),
      values.chatgptWebImageMaxFinalizers
    );
  }
  if (dirtyFields.has('chatgptWebImageCompletionReserveMegabytes')) {
    setIntFromStringInDoc(
      doc,
      web('completion-reserve-megabytes', 'completionReserveMegabytes'),
      values.chatgptWebImageCompletionReserveMegabytes
    );
  }
  if (dirtyFields.has('chatgptWebImageMemoryCapacityMegabytes')) {
    setIntFromStringInDoc(
      doc,
      web('memory-capacity-megabytes', 'memoryCapacityMegabytes'),
      values.chatgptWebImageMemoryCapacityMegabytes
    );
  }
  if (dirtyFields.has('chatgptWebImagePollConcurrency')) {
    setIntFromStringInDoc(
      doc,
      web('poll-concurrency', 'pollConcurrency'),
      values.chatgptWebImagePollConcurrency
    );
  }
  if (dirtyFields.has('chatgptWebImagePollStallBreakerEnabled')) {
    doc.setIn(
      web('poll-stall-breaker-enabled', 'pollStallBreakerEnabled'),
      values.chatgptWebImagePollStallBreakerEnabled
    );
  }
  if (dirtyFields.has('chatgptWebImagePollStallSeconds')) {
    setIntFromStringInDoc(
      doc,
      web('poll-stall-seconds', 'pollStallSeconds'),
      values.chatgptWebImagePollStallSeconds
    );
  }
  if (dirtyFields.has('chatgptWebImageRequestTimeoutSeconds')) {
    setIntFromStringInDoc(
      doc,
      web('request-timeout-seconds', 'requestTimeoutSeconds'),
      values.chatgptWebImageRequestTimeoutSeconds
    );
  }
  if (dirtyFields.has('chatgptWebImageBootstrapTimeoutSeconds')) {
    setIntFromStringInDoc(
      doc,
      web('bootstrap-timeout-seconds', 'bootstrapTimeoutSeconds'),
      values.chatgptWebImageBootstrapTimeoutSeconds
    );
  }
  if (dirtyFields.has('chatgptWebImageBootstrapRetries')) {
    setIntFromStringInDoc(
      doc,
      web('bootstrap-retries', 'bootstrapRetries'),
      values.chatgptWebImageBootstrapRetries
    );
  }
  if (dirtyFields.has('chatgptWebImageMemoryFinalizerConcurrency')) {
    setIntFromStringInDoc(
      doc,
      web('memory-finalizer-concurrency', 'memoryFinalizerConcurrency'),
      values.chatgptWebImageMemoryFinalizerConcurrency
    );
  }
}
