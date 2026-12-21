import { afterEach, it, expect, vi } from 'vitest';
import { authFilesApi } from './authFiles';
import { apiClient } from './client';
import { chatGptWebApi } from './chatgptWeb';
import { codexAgentIdentityApi } from './codexAgentIdentity';

afterEach(() => vi.restoreAllMocks());

it('carries source conditions only on requests for the selected files', async () => {
  const post = vi.spyOn(apiClient, 'post').mockResolvedValue({});
  const name = 'one.json',
    revision = 'revision-at-selection',
    revisions = { [name]: revision };
  await authFilesApi.restoreFile(name, revision);
  await authFilesApi.clearSelectedCooldowns({
    items: [{ name, credential_revision: revision, models: ['model'] }],
  });
  await chatGptWebApi.relogin(name, revision);
  await chatGptWebApi.startConversionTask([name], revisions);
  await codexAgentIdentityApi.startNamesTask([name], 'agentIdentity', revisions);
  expect(post).toHaveBeenNthCalledWith(1, '/auth-files/restore', {
    name,
    credential_revision: revision,
  });
  expect(post).toHaveBeenNthCalledWith(2, '/auth-files/cooldowns/clear-selected', {
    items: [expect.objectContaining({ name, models: ['model'], credential_revision: revision })],
  });
  expect(post).toHaveBeenNthCalledWith(
    3,
    '/chatgpt-web/auth-files/one.json/relogin',
    undefined,
    expect.objectContaining({ headers: { 'X-CPA-Credential-Revision': revision } })
  );
  expect(post).toHaveBeenNthCalledWith(
    4,
    '/chatgpt-web/conversion-tasks',
    expect.objectContaining({ names: [name], credential_revisions: revisions })
  );
  expect(post).toHaveBeenNthCalledWith(
    5,
    '/codex/agent-identity/conversion-tasks',
    expect.objectContaining({ names: [name], credential_revisions: revisions })
  );
  await chatGptWebApi.relogin(name);
  expect(post.mock.calls[5][2]).not.toHaveProperty('headers');
});
