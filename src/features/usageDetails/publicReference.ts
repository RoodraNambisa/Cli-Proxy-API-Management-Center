// Only public identifiers may be used as URL parameters. Older CPA IDs can
// contain dots and colons, but masked session hashes are not local request IDs.
const privateValue =
  /(?:^|[/:])(?:[srp]k[-_]|AIza|hf_|gh[pousr]_|(?:proxy[-_]?)?authorization[:._-]|bearer[:._-]|eyJ[^.]*\.|(?:api[-_]?key|(?:access|refresh|id|dca)?[-_]?token|secret|password|cookie|sha256):)|\.json$|^[a-f0-9]{64}$/i;

export function linkable(value: string) {
  return /[\p{L}\p{N}]/u.test(value) && !privateValue.test(value);
}

export function validExactRequestId(value: string) {
  return /^[a-zA-Z0-9._:-]{1,128}$/.test(value) && linkable(value);
}
