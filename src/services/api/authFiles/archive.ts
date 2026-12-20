import type { RawHeaders, AuthFileArchiveRequest, AuthFileArchiveResult } from './types';
import { apiClient } from '../client';

const readHeaderValue = (headers: RawHeaders, key: string): string | null => {
  if (!headers) return null;

  const headerGetter = (headers as { get?: (name: string) => unknown }).get;
  if (typeof headerGetter === 'function') {
    const value = headerGetter.call(headers, key);
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }

  const entry = headers[key] ?? headers[key.toLowerCase()] ?? headers[key.toUpperCase()];
  if (Array.isArray(entry)) {
    const matched = entry.find((value) => typeof value === 'string' && value.trim());
    return typeof matched === 'string' ? matched.trim() : null;
  }
  return typeof entry === 'string' && entry.trim() ? entry.trim() : null;
};

const parseDownloadFilename = (headers: RawHeaders, fallback: string): string => {
  const disposition = readHeaderValue(headers, 'content-disposition');
  if (!disposition) return fallback;

  const utf8Match = disposition.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
  if (utf8Match?.[1]) {
    try {
      const decoded = decodeURIComponent(utf8Match[1].trim());
      if (decoded) return decoded;
    } catch {
      // Ignore malformed RFC5987 filename values and continue falling back.
    }
  }

  const quotedMatch = disposition.match(/filename\s*=\s*"([^"]+)"/i);
  if (quotedMatch?.[1]?.trim()) {
    return quotedMatch[1].trim();
  }

  const plainMatch = disposition.match(/filename\s*=\s*([^;]+)/i);
  if (plainMatch?.[1]?.trim()) {
    return plainMatch[1].trim();
  }

  return fallback;
};

export const AUTH_FILES_ARCHIVE_FALLBACK_NAME = 'auth-files.zip';

export const downloadAuthFilesArchive = async (
  payload: AuthFileArchiveRequest
): Promise<AuthFileArchiveResult> => {
  const response = await apiClient.requestRaw({
    url: '/auth-files/archive',
    method: 'POST',
    data: payload,
    responseType: 'blob',
  });

  const blob = response.data instanceof Blob ? response.data : new Blob([response.data]);
  const filename = parseDownloadFilename(
    response.headers as RawHeaders,
    AUTH_FILES_ARCHIVE_FALLBACK_NAME
  );
  return { blob, filename };
};
