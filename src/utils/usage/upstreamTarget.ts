// Only accept the public templates emitted by the gateway. Older snapshots
// and extension data can contain credentials, customer paths or raw queries.
const templates = new Set([
  '/backend-api/codex/responses/compact',
  '/backend-api/codex/responses',
  '/backend-api/codex/realtime/calls',
  '/backend-api/codex/images/generations',
  '/backend-api/codex/images/edits',
  '/live/sessions/{id}/attach',
  '/live/sessions/{id}/fork',
  '/live/sessions/{id}/content',
  '/live/connections/{id}',
  '/live/connections',
  '/live/sessions',
  '/realtime/translations/client_secrets',
  '/realtime/translations/calls',
  '/realtime/translations',
  '/realtime/client_secrets',
  '/realtime/calls/{id}/hangup',
  '/realtime/calls',
  '/realtime',
  '/audio/transcriptions',
  '/audio/translations',
  '/audio/speech',
  '/messages/count_tokens',
  '/responses/compact',
  '/responses',
  '/chat/completions',
  '/completions',
  '/messages',
  '/decisions',
  '/images/generations',
  '/images/edits',
  '/interactions',
  '/embeddings',
  '/videos',
  '/files',
  '/models/{model}:generateContent',
  '/models/{model}:streamGenerateContent',
  '/models/{model}:countTokens',
]);

export function readUpstreamTarget(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 240) return;
  const match = /^(?:https?|wss?):\/\/([a-z0-9.-]+|\[[0-9a-f:]+\])(?::([0-9]{1,5}))?(\/.*)?$/.exec(
    value
  );
  if (!match) return;
  const [, host, port, path] = match;
  if (host.length > 140 || (port && (+port < 1 || +port > 65535))) return;
  if (
    host[0] !== '[' &&
    host.split('.').some((part) => !part || part.length > 48 || /^(?:sk|ghp)-/.test(part))
  )
    return;
  if (path && !templates.has(path.replace(/^\/v1\//, '/'))) return;
  return value;
}
