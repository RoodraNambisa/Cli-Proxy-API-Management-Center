import { withRequestSignal } from './requestSignal';
import type { AxiosRequestConfig } from 'axios';
import { apiClient, type ApiClientConnectionSnapshot } from './client';

// Treat the tag as opaque. Do not turn weak validators into strong ones or
// derive a validator from client-side YAML serialization.
export function strongConfigETag(headers: Record<string, unknown>): string | undefined {
  const tag = headers.etag ?? headers.ETag;
  return typeof tag === 'string' && /^"[^"\s]*"$/.test(tag) ? tag : undefined;
}

export function isConfigConflict(error: unknown) {
  const response = error as { status?: number; data?: { error?: string } } | null;
  return (
    response?.status === 412 ||
    (response?.status === 409 && response.data?.error === 'config_changed')
  );
}

// A single save may write YAML followed by several independently edited panels.
// Only that save's own successful response can advance its version.
export class ConfigWriteVersion {
  conflict = false;
  constructor(
    readonly connection: ApiClientConnectionSnapshot,
    private tag: string,
    private readonly signal: AbortSignal
  ) {}

  // A refresh cannot advance the validator of a panel that still holds a draft.
  matchesSnapshot(tag: string | undefined): boolean {
    return !this.conflict && !!this.tag && this.tag === tag;
  }

  async write(
    method: 'PUT' | 'PATCH',
    url: string,
    data: unknown,
    options: AxiosRequestConfig = {}
  ) {
    if (this.conflict || !this.tag) {
      this.conflict = true;
      throw Object.assign(new Error('Missing config version'), { status: 412 });
    }
    const tag = this.tag;
    try {
      const response = await withRequestSignal(
        this.signal,
        options.signal as AbortSignal | undefined,
        (signal) =>
          apiClient.requestRawAtConnection(this.connection, {
            ...options,
            url,
            method,
            data,
            signal,
            headers: { ...options.headers, 'If-Match': tag },
          })
      );
      this.tag = strongConfigETag(response.headers) ?? '';
      return response.data;
    } catch (err) {
      if (isConfigConflict(err)) this.conflict = true;
      throw err;
    }
  }
}
