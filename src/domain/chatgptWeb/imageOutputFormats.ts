import serverDefaults from '@/contracts/server-defaults.json';

export const IMAGE_FORMATS_KEY = 'model-output-formats';
export const IMAGE_FORMATS_FEATURE = 'image_model_output_formats_v1';
export const IMAGE_OUTPUT_FORMATS = ['png', 'jpeg', 'webp', 'gif'] as const;
export type ImageOutputFormat = (typeof IMAGE_OUTPUT_FORMATS)[number];
export type ModelOutputFormats = Record<string, ImageOutputFormat[]>;
export const DEFAULT_WEB_IMAGE_ALIASES = serverDefaults.images.webModels.map(({ id }) => id);
export const aliasKey = (value: string) => value.trim().toLowerCase();
export function effectiveImageAliases(
  models: string[],
  legacy: string,
  defaults = DEFAULT_WEB_IMAGE_ALIASES
): string[] {
  const unique = models
    .map((m) => m.trim())
    .filter((m, i, all) => m && all.findIndex((n) => aliasKey(n) === aliasKey(m)) === i);
  if (unique.length) return unique;
  return legacy.trim() && legacy.trim() !== serverDefaults.images.defaultModel
    ? [legacy.trim()]
    : [...defaults];
}
export function readModelOutputFormats(value: unknown, aliases?: string[]): ModelOutputFormats {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error('image_output_formats');
  const result: ModelOutputFormats = {};
  for (const [model, raw] of Object.entries(value)) {
    const key = aliasKey(model);
    if (
      !key ||
      Object.prototype.hasOwnProperty.call(result, key) ||
      (aliases && !aliases.some((a) => aliasKey(a) === key)) ||
      !Array.isArray(raw) ||
      !raw.length
    )
      throw new Error('image_output_formats');
    const formats = raw.map((f) =>
      typeof f === 'string' ? f.trim().toLowerCase().replace(/^jpg$/, 'jpeg') : ''
    );
    if (formats.some((f) => !IMAGE_OUTPUT_FORMATS.includes(f as ImageOutputFormat)))
      throw new Error('image_output_formats');
    Object.defineProperty(result, key, {
      value: IMAGE_OUTPUT_FORMATS.filter((f) => formats.includes(f)),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return result;
}
export function imageFormatsInvalid(value: unknown, models: string[], legacy: string): boolean {
  try {
    readModelOutputFormats(value, effectiveImageAliases(models, legacy));
    return false;
  } catch {
    return true;
  }
}
export interface ImageFormatsCapability {
  supported_formats: ImageOutputFormat[];
  default_formats: ImageOutputFormat[];
  default_overrides: ModelOutputFormats;
  default_aliases: string[];
  aliases: Array<{ model: string; output_formats: ImageOutputFormat[] }>;
}
