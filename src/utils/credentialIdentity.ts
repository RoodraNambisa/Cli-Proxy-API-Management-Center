import type { AuthFileItem } from '@/types/authFile';

// The server may reuse a file name and index after account replacement.
// Ignore status, quota, sort position and other mutable display properties.
export const credentialIdentity = (file: AuthFileItem) => {
  // Keep only the account claim from the management summary.
  const claims = file.id_token as { chatgpt_account_id?: string } | undefined;
  const account = [
    file.credential_revision,
    file.credential_id,
    file.fill_order?.record_id,
    file.credential_uid,
    file.chatgpt_account_id ?? file.chatgptAccountId,
    file.account_id ?? file.accountId,
    claims?.chatgpt_account_id,
    file.email,
    typeof file.account === 'string' && file.account_type !== 'api_key' ? file.account : undefined,
    file.config_ref?.id,
    file.config_ref?.revision,
  ];
  // A path-based id and auth index can be reused when an anonymous file is replaced.
  const revision = account.some(Boolean)
    ? undefined
    : [file.modtime ?? file.modified ?? file.updated_at, file.size];
  return JSON.stringify([
    file.name,
    file.provider ?? file.type,
    file.entry_kind ?? (file.config_ref ? 'api' : 'file'),
    String(file.auth_index ?? file.authIndex ?? '').trim(),
    file.id,
    ...account,
    revision,
  ]);
};
