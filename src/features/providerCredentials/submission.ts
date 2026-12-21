// A response may be lost after the server commits. Repeating a create
// from the same draft can then add a second channel. Own the result in the
// editor, separate from model discovery and from reads before a write.
export class UnconfirmedProviderWrite extends Error {}

export function providerWriteNotice(error: unknown) {
  if (error instanceof UnconfirmedProviderWrite) return 'provider_draft.uncertain';
  const { status, data } = (error ?? {}) as {
    status?: number;
    data?: { code?: string; error?: string };
  };
  if (status === 400 && (data?.code ?? data?.error) === 'inactive_credential_conflict') {
    return 'provider_draft.inactive_conflict';
  }
}

export class ProviderSubmission {
  private uncertain = false;
  private pending = false;

  async send<T>(write: () => Promise<T>): Promise<T> {
    if (this.uncertain) throw new UnconfirmedProviderWrite();
    if (this.pending) throw new DOMException('Submission in progress', 'AbortError');
    this.pending = true;
    try {
      return await write();
    } catch (err) {
      const status = Number((err as { status?: number })?.status);
      const code = (err as { data?: { error?: string } })?.data?.error;
      if (
        (status >= 400 && status < 500 && status !== 408) ||
        code === 'config_busy' ||
        code === 'proxy_unavailable'
      )
        throw err;
      this.uncertain = true;
      throw new UnconfirmedProviderWrite();
    } finally {
      this.pending = false;
    }
  }
}
