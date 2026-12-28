// Match the server's canonical address (netip.Addr.Unmap). Accept only IP
// literals so arbitrary search text cannot reach the exact-match query string.
export function normalizeClientIp(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  const ip = value.trim();
  if (!ip || ip.length > 45) return;
  if (!ip.includes(':')) {
    const parts = ip.split('.');
    if (
      parts.length === 4 &&
      parts.every((part) => /^(0|[1-9]\d{0,2})$/.test(part) && Number(part) <= 255)
    )
      return ip;
    return;
  }
  if (!/^[\da-f:.]+$/i.test(ip)) return;
  // The URL parser validates and compresses IPv6 locally, without a lookup.
  try {
    const address = new URL('http://[' + ip + ']/').hostname.slice(1, -1);
    const mapped = /^::ffff:([\da-f]+):([\da-f]+)$/.exec(address);
    if (!mapped) return address;
    const high = parseInt(mapped[1], 16);
    const low = parseInt(mapped[2], 16);
    return [high >> 8, high & 255, low >> 8, low & 255].join('.');
  } catch {
    return;
  }
}

// Display hint for normalized addresses only. Proxy trust is decided by CPA.
export function isLocalClientIp(ip: string): boolean {
  if (ip.includes(':')) return ip === '::1' || /^(?:f[cd][\da-f]{2}|fe[89ab][\da-f]):/.test(ip);
  const [a, b] = ip.split('.', 2).map(Number);
  return (
    a === 10 ||
    a === 127 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254)
  );
}
