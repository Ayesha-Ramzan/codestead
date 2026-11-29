import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execute = promisify(execFile);

export function githubCredential(configuredToken?: string) {
  const configured = configuredToken?.trim();
  if (configured) return async () => configured;

  let expires = 0;
  let pending: Promise<string | undefined>;
  return () => {
    if (Date.now() >= expires) {
      expires = Date.now() + 10_000;
      pending = execute('gh', ['auth', 'token', '--hostname', 'github.com'], {
        timeout: 2000, maxBuffer: 4096, env: { ...process.env, GH_PROMPT_DISABLED: '1' }
      }).then(({ stdout }) => {
        const token = stdout.trim();
        return /^[A-Za-z0-9_]+$/.test(token) ? token : undefined;
      }).catch(() => undefined);
    }
    return pending;
  };
}
