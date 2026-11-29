import type { IncomingMessage } from 'node:http';

/**
 * Only same-origin browser requests to a loopback address, or to a host listed in
 * PUBLIC_HOSTS, may use the API. This keeps other websites from using a visitor's
 * Codestead server (and its GitHub or AI credentials) on their behalf.
 */
export function accessCheck(publicHosts = '') {
  const extra = publicHosts.split(',').map(host => host.trim().toLowerCase()).filter(Boolean);
  return (request: IncomingMessage) => {
    const host = request.headers.host?.toLowerCase() ?? '';
    const origin = request.headers.origin;
    const site = request.headers['sec-fetch-site'];
    const hostAllowed = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host) || extra.includes(host);
    const originAllowed = !origin || origin === 'http://' + host || origin === 'https://' + host;
    const siteAllowed = !site || site === 'same-origin' || site === 'none';
    return hostAllowed && originAllowed && siteAllowed;
  };
}
