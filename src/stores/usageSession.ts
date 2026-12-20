import type { UsageDetailsQuery } from '@/types';
import type { UsageDetail } from '@/utils/usage';
import { assertNotAborted } from '@/services/api/requestSignal';
import i18n from '@/i18n';

export const getErrorMessage = (error: unknown) =>
  error instanceof Error
    ? error.message
    : typeof error === 'string'
      ? error
      : i18n.t('usage_stats.loading_error');

export const isNotFoundError = (error: unknown): boolean =>
  Boolean(
    error &&
    typeof error === 'object' &&
    'status' in error &&
    Number((error as { status?: unknown }).status) === 404
  );

const createUnsupportedCapabilityError = (): Error & { status: number } =>
  Object.assign(new Error(i18n.t('usage_stats.state_unsupported')), { status: 404 });

type Capability = 'meta' | 'summary' | 'details' | 'auths';

// Never store management keys or search terms on the observable store. A new
// connection replaces this object; late replies can only touch their own session.
export class UsageSession {
  private readonly unsupported = new Set<Capability>();
  readonly origins = new WeakMap<UsageDetail[], UsageDetailsQuery>();
  summary = 0;
  details = 0;
  auths = 0;
  pending: { id: number; rangeKey: string; promise: Promise<void>; signal?: AbortSignal } | null =
    null;

  async request<T>(
    capability: Capability,
    request: () => Promise<T>,
    signal?: AbortSignal
  ): Promise<T> {
    assertNotAborted(signal);
    const owner = capability === 'meta' ? 'summary' : capability;
    const token = this[owner];
    if (this.unsupported.has(capability)) throw createUnsupportedCapabilityError();
    try {
      const response = await request();
      assertNotAborted(signal);
      return response;
    } catch (error: unknown) {
      assertNotAborted(signal);
      if (!isNotFoundError(error)) throw error;
      if (token === this[owner]) this.unsupported.add(capability);
      throw createUnsupportedCapabilityError();
    }
  }
}
