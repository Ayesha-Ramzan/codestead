import { execFile } from 'node:child_process';
import { isAbsolute } from 'node:path';
import { promisify } from 'node:util';
import { repoFromInput } from '../src/model';

const execute = promisify(execFile);

export interface LocalPreview {
  fullName: string;
  url: string;
  checkout: string;
  revision: string;
  branch: string;
}

function isEntry(value: unknown): value is Omit<LocalPreview, 'fullName'> {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<Omit<LocalPreview, 'fullName'>>;
  return typeof item.checkout === 'string' && isAbsolute(item.checkout) &&
    typeof item.revision === 'string' && /^[a-f0-9]{40}$/.test(item.revision) &&
    typeof item.branch === 'string' && item.branch.length > 0 && item.branch.length <= 120 &&
    typeof item.url === 'string' && /^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):[1-9]\d{1,4}\/$/.test(item.url) &&
    Number(item.url.match(/:(\d+)\/$/)?.[1]) <= 65535;
}

export function localPreviews(config?: string) {
  const entries = new Map<string, LocalPreview>();
  if (!config) return entries;
  let decoded: unknown;
  try { decoded = JSON.parse(config); } catch { return entries; }
  if (!decoded || typeof decoded !== 'object' || Array.isArray(decoded)) return entries;
  for (const [fullName, value] of Object.entries(decoded)) {
    const parsed = repoFromInput(fullName);
    if (!parsed || fullName !== parsed.owner + '/' + parsed.repo || !isEntry(value)) continue;
    entries.set(fullName.toLowerCase(), { ...value, fullName });
  }
  return entries;
}

export async function localTree(preview: LocalPreview) {
  const { stdout } = await execute('git', ['ls-tree', '-rlz', '--full-tree', preview.revision], {
    cwd: preview.checkout, timeout: 4000, maxBuffer: 5 * 1024 * 1024
  });
  const files = new Map<string, number>();
  for (const item of stdout.split('\0')) {
    const end = item.indexOf('\t');
    if (end < 0) continue;
    const [mode, type, , size] = item.slice(0, end).trim().split(/\s+/);
    if (type === 'blob' && mode !== '120000' && /^\d+$/.test(size)) files.set(item.slice(end + 1), Number(size));
  }
  return files;
}
