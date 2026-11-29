import { lookup } from 'node:dns/promises';

/* Checks whether a project's published site allows itself to be shown inside a frame. */

export function isPrivateAddress(address: string) {
  const value = address.toLowerCase().replace(/^::ffff:/, '');
  return /^(?:0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(value) ||
    /^(?:::1?$|f[cd]|fe80)/.test(value);
}

export function headersAllowFraming(headers: Headers) {
  const policy = headers.get('content-security-policy') ?? '';
  const ancestors = /(?:^|[;,])\s*frame-ancestors\s+([^;,]*)/i.exec(policy)?.[1];
  // frame-ancestors replaces X-Frame-Options when both are present.
  if (ancestors !== undefined) return ancestors.trim().split(/\s+/).some(source => source === '*' || source === 'https:');
  return !/deny|sameorigin/i.test(headers.get('x-frame-options') ?? '');
}

/** The website address comes from repository settings, so private network targets are never fetched. */
export async function canFrame(website: string) {
  let url = new URL(website);
  try {
    for (let hop = 0; hop < 4; hop++) {
      if (url.protocol !== 'https:' || url.port || url.username) return false;
      const addresses = await lookup(url.hostname, { all: true });
      if (!addresses.length || addresses.some(item => isPrivateAddress(item.address))) return false;
      const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(8_000) });
      await response.body?.cancel();
      const location = response.headers.get('location');
      if (response.status >= 300 && response.status < 400 && location) {
        url = new URL(location, url);
        continue;
      }
      return headersAllowFraming(response.headers);
    }
    return false;
  } catch {
    // Unknown: let the browser try; the page keeps its "open in new tab" link.
    return true;
  }
}
