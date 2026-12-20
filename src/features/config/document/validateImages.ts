import { imageUsageProfilesInvalid } from '@/features/chatgptWeb/imageUsageProfiles';
import { imageFormatsInvalid } from '@/features/chatgptWeb/imageOutputFormats';
import type { VisualConfigValidationErrors, VisualConfigValues } from '@/types/visualConfig';
import {
  getCapacityIntegerError,
  getIntegerRangeError,
  getSafeIntegerStringListError,
  getHttpStatusRangeError,
  getNonNegativeIntegerError,
} from './validationNumbers';

type ImageSettings = Pick<
  VisualConfigValues,
  Extract<keyof VisualConfigValues, `chatgptWeb${string}`> | 'images'
>;

function aspectRatioError(value: string) {
  const trimmed = value.trim();
  const parsed = Number(trimmed);
  return trimmed && Number.isFinite(parsed) && parsed >= 0 && parsed <= 10
    ? undefined
    : 'number_range_0_10';
}

const reasoningModes = ['auto', 'instant', 'low', 'medium', 'high', 'xhigh', ''];

function reasoningError(mode: string, upstream: string) {
  const normalized = mode.trim().toLowerCase();
  if (!reasoningModes.includes(normalized)) return 'image_reasoning_mode';
  if (normalized === 'instant' && !['', 'auto'].includes(upstream.trim()))
    return 'image_instant_requires_auto';
}

export function validateChatGPTWeb(values: ImageSettings, errors: VisualConfigValidationErrors) {
  errors.chatgptWebImageUsageModelProfiles = imageUsageProfilesInvalid(
    values.chatgptWebImageUsageProfile,
    values.chatgptWebImageUsageModelProfiles,
    values.chatgptWebImageModels,
    values.images.imageModel
  )
    ? 'image_usage_profiles'
    : undefined;
  errors.chatgptWebModelOutputFormats = imageFormatsInvalid(
    values.chatgptWebModelOutputFormats,
    values.chatgptWebImageModels,
    values.images.imageModel
  )
    ? 'image_output_formats'
    : undefined;
  errors.chatgptWebAutoDeleteDeadPriorities = getSafeIntegerStringListError(
    values.chatgptWebAutoDeleteDeadPriorities
  );
  errors.chatgptWebAutoReloginWorkers = getIntegerRangeError(
    values.chatgptWebAutoReloginWorkers,
    1,
    256,
    'integer_range_1_256'
  );
  errors.chatgptWebAutoReloginQueueSize = getIntegerRangeError(
    values.chatgptWebAutoReloginQueueSize,
    1,
    1_000_000,
    'integer_range_1_1000000'
  );
  errors.chatgptWebManualReloginConcurrency = getCapacityIntegerError(
    values.chatgptWebManualReloginConcurrency,
    1
  );
  errors.chatgptWebGIFAspectRatioMaxErrorPercent =
    values.chatgptWebGIFAspectRatioMaxErrorPercent.trim()
      ? aspectRatioError(values.chatgptWebGIFAspectRatioMaxErrorPercent)
      : undefined;
  errors.chatgptWebAspectRatioMaxErrorPercent = aspectRatioError(
    values.chatgptWebAspectRatioMaxErrorPercent
  );
  errors.chatgptWebMaxResizeEdgePixels = getIntegerRangeError(
    values.chatgptWebMaxResizeEdgePixels,
    1,
    3840,
    'integer_range_1_3840'
  );
  errors.chatgptWebImageReasoningMode = reasoningError(
    values.chatgptWebImageReasoningMode,
    values.chatgptWebImageUpstreamModel
  );
  errors.chatgptWebStrictSize =
    values.chatgptWebStrictSize && !values.chatgptWebAdaptSizeToAspectRatio
      ? 'strict_size_requires_aspect_adaptation'
      : undefined;
  errors.chatgptWebResizeToRequestedSize =
    values.chatgptWebResizeToRequestedSize && !values.chatgptWebAdaptSizeToAspectRatio
      ? 'resize_requires_aspect_adaptation'
      : undefined;
  errors.chatgptWebResizeFilter = ['catmull-rom', 'approx-bilinear'].includes(
    values.chatgptWebResizeFilter
  )
    ? undefined
    : 'resize_filter';
}

export function validateImageCapacity(values: ImageSettings, errors: VisualConfigValidationErrors) {
  errors.chatgptWebMaxImageResponseMegabytes = getIntegerRangeError(
    values.chatgptWebMaxImageResponseMegabytes,
    1,
    256,
    'integer_range_1_256'
  );
  errors.chatgptWebNAggregationMaxRetries = getIntegerRangeError(
    values.chatgptWebNAggregationMaxRetries,
    0,
    3,
    'integer_range_0_3'
  );
  errors.chatgptWebMaxN = getIntegerRangeError(values.chatgptWebMaxN, 1, 10, 'integer_range_1_10');
  errors.chatgptWebNAggregationConcurrency = getIntegerRangeError(
    values.chatgptWebNAggregationConcurrency,
    1,
    10,
    'integer_range_1_10'
  );
  errors.chatgptWebImageMaxInFlight = getCapacityIntegerError(values.chatgptWebImageMaxInFlight, 1);
  errors.chatgptWebImageAdmissionQueueSize = getCapacityIntegerError(
    values.chatgptWebImageAdmissionQueueSize,
    0
  );
  errors.chatgptWebImageAdmissionWaitMilliseconds = getCapacityIntegerError(
    values.chatgptWebImageAdmissionWaitMilliseconds,
    0
  );
  errors.chatgptWebImageMaxFinalizers = getCapacityIntegerError(
    values.chatgptWebImageMaxFinalizers,
    1
  );
  errors.chatgptWebImageCompletionReserveMegabytes = getCapacityIntegerError(
    values.chatgptWebImageCompletionReserveMegabytes,
    0
  );
  errors.chatgptWebImageMemoryCapacityMegabytes = getCapacityIntegerError(
    values.chatgptWebImageMemoryCapacityMegabytes,
    1
  );
  errors.chatgptWebImagePollConcurrency = getCapacityIntegerError(
    values.chatgptWebImagePollConcurrency,
    1
  );
  errors.chatgptWebImagePollStallSeconds = getIntegerRangeError(
    values.chatgptWebImagePollStallSeconds,
    30,
    3600,
    'integer_range_30_3600'
  );
  errors.chatgptWebImageRequestTimeoutSeconds = getIntegerRangeError(
    values.chatgptWebImageRequestTimeoutSeconds,
    0,
    86400,
    'integer_range_0_86400'
  );
  errors.chatgptWebImageBootstrapTimeoutSeconds = getIntegerRangeError(
    values.chatgptWebImageBootstrapTimeoutSeconds,
    0,
    3600,
    'integer_range_0_3600'
  );
  errors.chatgptWebImageBootstrapRetries = getIntegerRangeError(
    values.chatgptWebImageBootstrapRetries,
    0,
    5,
    'integer_range_0_5'
  );
  errors['images.codexRequestTimeoutSeconds'] = getIntegerRangeError(
    values.images.codexRequestTimeoutSeconds,
    0,
    86400,
    'integer_range_0_86400'
  );
  errors.chatgptWebImageMemoryFinalizerConcurrency = getCapacityIntegerError(
    values.chatgptWebImageMemoryFinalizerConcurrency,
    1
  );
}

export function validateImages(
  images: VisualConfigValues['images'],
  errors: VisualConfigValidationErrors
) {
  errors['images.unsupportedStatusCode'] = getHttpStatusRangeError(images.unsupportedStatusCode);
  errors['images.streamFlushIntervalMs'] = getNonNegativeIntegerError(images.streamFlushIntervalMs);
  errors['images.streamFlushMinBytes'] = getNonNegativeIntegerError(images.streamFlushMinBytes);
  errors['images.native.generations.unsupportedModelStatusCode'] = getHttpStatusRangeError(
    images.native.generations.unsupportedModelStatusCode
  );
  errors['images.native.edits.unsupportedModelStatusCode'] = getHttpStatusRangeError(
    images.native.edits.unsupportedModelStatusCode
  );
}
