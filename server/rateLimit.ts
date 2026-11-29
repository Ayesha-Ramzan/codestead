import type { IncomingMessage } from 'node:http';

/** Fixed-window request limit per visitor address, kept in memory. */
export function rateLimit(max: number, windowMs: number, trustProxy = false) {
  const seen = new Map<string, { start: number; count: number }>();
  return (request: IncomingMessage, now = Date.now()) => {
    // Behind a host's proxy the last forwarded entry is the one that proxy added.
    const forwarded = trustProxy ? String(request.headers['x-forwarded-for'] ?? '').split(',').at(-1)?.trim() : '';
    const address = forwarded || request.socket?.remoteAddress || 'unknown';
    let entry = seen.get(address);
    if (!entry || now - entry.start >= windowMs) {
      entry = { start: now, count: 0 };
      seen.set(address, entry);
      if (seen.size > 10_000) seen.delete(seen.keys().next().value!);
    }
    return ++entry.count <= max;
  };
}
