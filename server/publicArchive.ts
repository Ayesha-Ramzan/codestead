import { unzipSync } from 'fflate';
import { PreviewError } from './preview';

const MAX_ARCHIVE_BYTES = 12 * 1024 * 1024;
const MAX_ARCHIVE_ENTRIES = 24_000;
const COMMIT_COMMENT_BYTES = 40;
const MAX_ARCHIVE_TIME = 110_000;
const MAX_ARCHIVE_IDLE_TIME = 16_000;

export async function publicArchive(repo: string, revision?: string) {
  const url = 'https://codeload.github.com/' + repo + '/zip/' + (revision ?? 'HEAD');
  const deadline = AbortSignal.timeout(MAX_ARCHIVE_TIME);
  const stalled = new AbortController();
  const signal = AbortSignal.any([deadline, stalled.signal]);
  const response = await fetch(url, { redirect: 'error', signal }).catch(() => null);
  if (response?.status === 404) throw new PreviewError(404, 'GitHub could not find this public repository or revision.');
  if (!response?.ok || !response.body) throw new PreviewError(502, 'Could not load the public source archive.');
  const reportedBytes = Number(response.headers.get('content-length') ?? 0);
  if (reportedBytes > MAX_ARCHIVE_BYTES) {
    await response.body.cancel();
    throw new PreviewError(429, 'GitHub’s API quota is reached and this public archive is too large for the fallback.');
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const timer = setTimeout(() => stalled.abort(), MAX_ARCHIVE_IDLE_TIME);
      const { done, value } = await reader.read().finally(() => clearTimeout(timer));
      if (done) break;
      length += value.length;
      if (length > MAX_ARCHIVE_BYTES) {
        await reader.cancel();
        throw new PreviewError(429, 'GitHub’s API quota is reached and this public archive is too large for the fallback.');
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof PreviewError) throw error;
    if (stalled.signal.aborted || deadline.aborted) {
      throw new PreviewError(504, 'GitHub’s archive download timed out. Try again on a faster connection.');
    }
    throw new PreviewError(502, 'GitHub stopped sending the public source archive. Try again.');
  }
  const archive = Buffer.concat(chunks, length);
  const footer = archive.length - 22 - COMMIT_COMMENT_BYTES;
  const sha = revision ?? (footer >= 0 && archive.readUInt32LE(footer) === 0x06054b50 &&
    archive.readUInt16LE(footer + 20) === COMMIT_COMMENT_BYTES
    ? archive.toString('ascii', footer + 22) : '');
  if (!/^[a-f0-9]{40}$/.test(sha)) throw new PreviewError(502, 'GitHub did not identify the archive revision.');
  const files = new Map<string, number>();
  let truncated = false;
  try {
    unzipSync(archive, {
      filter(entry) {
        const path = entry.name.slice(entry.name.indexOf('/') + 1);
        if (path && !path.endsWith('/') && path.split('/').every(part => part && part !== '..' && part !== '.')) {
          if (files.size < MAX_ARCHIVE_ENTRIES) files.set(path, entry.originalSize);
          else truncated = true;
        }
        return false;
      }
    });
  } catch {
    throw new PreviewError(502, 'GitHub returned an unreadable source archive.');
  }
  return { sha, files, truncated };
}
