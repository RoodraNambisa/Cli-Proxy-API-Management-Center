type CodexSettings = Record<string, unknown> | null | undefined;

export function readCodexStreamTimeout(codex: CodexSettings): string | undefined {
  const value =
    codex && Object.prototype.hasOwnProperty.call(codex, 'stream-bootstrap-timeout')
      ? codex['stream-bootstrap-timeout']
      : codex?.streamBootstrapTimeout;
  if (value == null) return undefined;
  if (value === 0) return '0';
  if (typeof value !== 'string') throw new Error('codex.stream-bootstrap-timeout');
  return value.trim();
}

const units: Record<string, bigint> = {
  ns: 1n,
  us: 1000n,
  µs: 1000n,
  μs: 1000n,
  ms: 1000000n,
  s: 1000000000n,
  m: 60000000000n,
  h: 3600000000000n,
};

// Keep Go duration syntax and its signed 64-bit nanosecond range.
export function validCodexStreamTimeout(input: string): boolean {
  const value = input.trim();
  if (/^(?:[+]?0|off|never|none|disabled|unlimited)?$/i.test(value)) return true;
  const token = /(\d+\.?\d*|\.\d+)(ns|us|µs|μs|ms|s|m|h)/y;
  let offset = value.startsWith('+') ? 1 : 0;
  if (offset === value.length) return false;
  let total = 0n;
  while (offset < value.length) {
    token.lastIndex = offset;
    const match = token.exec(value);
    if (!match) return false;
    const [integer, decimal = ''] = match[1].split('.');
    const whole = integer.replace(/^0+/, '');
    if (whole.length > 19) return false;
    const fraction = decimal.slice(0, 19);
    const unit = units[match[2]];
    total += BigInt(whole) * unit + (BigInt(fraction) * unit) / 10n ** BigInt(fraction.length);
    if (total > 9223372036854775807n) return false;
    offset = token.lastIndex;
  }
  return true;
}
