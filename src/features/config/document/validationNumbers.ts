import type { VisualConfigValidationErrorCode } from '@/types/visualConfig';
import { parseIntegerListText, parseIntegerString } from './yaml';

// Legacy numeric inputs allow a blank value and negative zero. Capacity
// controls require decimal digits and a safe integer even when zero is valid.
export function getNonNegativeIntegerError(value: string): 'non_negative_integer' | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (!/^-?\d+$/.test(trimmed)) return 'non_negative_integer';
  return Number(trimmed) >= 0 ? undefined : 'non_negative_integer';
}

export function getIntegerListError(value: string): 'integer_list' | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return parseIntegerListText(value).valid ? undefined : 'integer_list';
}

export function getIntegerError(value: string): 'integer' | undefined {
  const trimmed = value.trim();
  if (!trimmed) return 'integer';
  if (!/^-?\d+$/.test(trimmed)) return 'integer';
  return Number.isSafeInteger(Number(trimmed)) ? undefined : 'integer';
}

export function getHttpStatusRangeError(value: string): 'http_status_range' | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (!/^\d+$/.test(trimmed)) return 'http_status_range';
  const parsed = Number(trimmed);
  return parsed >= 400 && parsed <= 599 ? undefined : 'http_status_range';
}

export function getOptionalHttpStatusCodeError(value: string): 'http_status_code' | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (!/^\d+$/.test(trimmed)) return 'http_status_code';
  const parsed = Number(trimmed);
  return parsed >= 100 && parsed <= 599 ? undefined : 'http_status_code';
}

export function getOptionalResponseStatusCodeError(value: string): 'http_status_range' | undefined {
  const trimmed = value.trim();
  if (!trimmed || trimmed === '0') return undefined;
  return getHttpStatusRangeError(value);
}

export function getSafeIntegerStringListError(values: string[]): 'integer_list' | undefined {
  return values.every((value) => parseIntegerString(value) !== null) ? undefined : 'integer_list';
}

export function getIntegerRangeError(
  value: string,
  min: number,
  max: number,
  errorCode: Extract<VisualConfigValidationErrorCode, `integer_range_${string}`>
): Extract<VisualConfigValidationErrorCode, `integer_range_${string}`> | undefined {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return errorCode;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed >= min && parsed <= max ? undefined : errorCode;
}

export function getCapacityIntegerError(
  value: string,
  minimum: 0 | 1
): 'non_negative_integer' | 'positive_integer' | undefined {
  const errorCode = minimum === 0 ? 'non_negative_integer' : 'positive_integer';
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return errorCode;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed >= minimum ? undefined : errorCode;
}

export function getHttpStatusListError(
  value: string
): 'integer_list' | 'http_status_list' | undefined {
  const parsed = parseIntegerListText(value);
  if (!parsed.valid) return 'integer_list';
  return parsed.values.every((statusCode) => statusCode >= 100 && statusCode <= 599)
    ? undefined
    : 'http_status_list';
}
