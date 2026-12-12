export const CODEX_IMAGE_FIELD = 'disable-image-generation';
export const CODEX_IMAGE_CAPABILITY = 'codex-credential-image-generation-supported';
export type CodexImageMode = boolean | 'chat' | 'passthrough';

export const normalizeCodexImageMode = (value: unknown): CodexImageMode | null => {
  if (value == null) return null;
  if (typeof value === 'boolean') return value;
  const mode = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (mode === 'true' || mode === 'false') return mode === 'true';
  if (mode === 'chat' || mode === 'passthrough') return mode;
  throw new Error('disable-image-generation must be false, true, chat or passthrough');
};

export const codexImageModeFromFile = (json: Record<string, unknown>) =>
  normalizeCodexImageMode(
    Object.prototype.hasOwnProperty.call(json, CODEX_IMAGE_FIELD)
      ? json[CODEX_IMAGE_FIELD]
      : json.disable_image_generation
  );

export const codexImageChoice = (mode: CodexImageMode | null | undefined) =>
  mode == null ? 'inherit' : String(mode);

export const hasCodexImageCapability = (raw?: Record<string, unknown> | null) =>
  raw?.[CODEX_IMAGE_CAPABILITY] === true;
