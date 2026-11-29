import type { IncomingMessage, ServerResponse } from 'node:http';
import { COMMIT_WINDOW, MAX_FILES, repoFromInput, type Activity, type History, type HistorySnapshot, type CityCommit, type CityData, type CityFile, type Dependencies, type PageOutline, type RenderedPreview, type RepositoryReadme } from '../src/model';
import { isDependencySource } from '../src/explorer';
import { resolveDependencies } from './imports';
import { entryPages, pageOutline, PreviewError, publicFileReader, readmePath, renderRepositoryPage, repositoryReadme, repositoryStack, type RepoFileReader } from './preview';
import { publicArchive } from './publicArchive';
import { localTree, type LocalPreview } from './localPreview';
import { githubCredential } from './githubAuth';
import { accessCheck } from './access';
import { canFrame } from './frame';

interface GithubRepo {
  name: string;
  full_name: string;
  default_branch: string;
  description?: string;
  homepage?: string;
  has_pages?: boolean;
  private?: boolean;
}

interface TreeResponse {
  sha: string;
  truncated: boolean;
  tree: { type: string; path: string; size?: number; mode: string; sha: string }[];
}

interface CommitFile {
  filename: string;
  previous_filename?: string;
}

interface GitHubCommit {
  sha: string;
  commit: { message: string; author?: { date: string }; committer?: { date: string } };
}

class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const CACHE_TIME = 5 * 60_000;
const MAX_SOURCE_BYTES = 256 * 1024;
const REST_REQUEST_RESERVE = 6;
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
interface RepositorySnapshot {
  city: CityData;
  rawFiles: Map<string, number>;
  blobIds?: Map<string, string>;
}

type ApiResult = RepositorySnapshot | Activity | History | Dependencies | RepositoryReadme | RenderedPreview | PageOutline;
const ignoredDirs = new Set(['node_modules', 'vendor', 'dist', 'build', 'coverage', '.next']);
const modelFile = /\.(?:glb|gltf|obj|fbx|stl|ply|dae)$/i;
const imageFile = /\.(?:png|jpe?g|gif|webp|bmp|tga|svg|avif)$/i;
const MAX_RAW_BYTES = 25 * 1024 * 1024;
const rawTypes: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif',
  bmp: 'image/bmp', svg: 'image/svg+xml', gltf: 'model/gltf+json', glb: 'model/gltf-binary', obj: 'text/plain; charset=utf-8',
  mtl: 'text/plain; charset=utf-8', dae: 'model/vnd.collada+xml'
};
const binary = /\.(?:png|jpe?g|webp|gif|ico|bmp|avif|heic|pdf|zip|gz|tar|woff2?|ttf|otf|mp[34]|mov|wav|wasm|so|dll|exe|bin|pyc|class|jar|lock)$/i;

function projectWebsite(repo: GithubRepo) {
  const input = repo.homepage?.trim();
  if (input) {
    try {
      const url = new URL(!/^[a-z][a-z\d+.-]*:/i.test(input) ? 'https://' + input : input);
      const host = url.hostname.toLowerCase();
      if (url.protocol === 'https:' && !url.username && !url.password && !url.port &&
        /^(?:[a-z\d-]+\.)+[a-z][a-z\d-]+$/i.test(host) &&
        !/(?:^|\.)(?:localhost|local|internal|github\.com)$/i.test(host)) {
        return { url: url.href, label: 'Project website' };
      }
    } catch {
      // Repositories can set a homepage to a value that is not a URL.
    }
  }
  if (repo.has_pages) {
    const [owner, name] = repo.full_name.split('/');
    const host = owner.toLowerCase() + '.github.io';
    return { url: 'https://' + host + '/' + (name.toLowerCase() === host ? '' : encodeURIComponent(name) + '/'), label: 'GitHub Pages' };
  }
  return null;
}

function repositorySnapshot(repo: GithubRepo, sha: string, rawFiles: Map<string, number>, truncated: boolean): RepositorySnapshot {
  const files: CityFile[] = [];
  for (const [path, size] of rawFiles) {
    if (!binary.test(path) && !path.split('/').slice(0, -1).some(part => ignoredDirs.has(part)) &&
      !/(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock)$/i.test(path)) files.push({ path, size });
  }
  files.sort((a, b) => a.path.localeCompare(b.path, 'en'));
  const paths = new Set(rawFiles.keys());
  const usable = [...paths].filter(path => !path.split('/').slice(0, -1).some(part => ignoredDirs.has(part))).sort();
  const assets = {
    models: usable.filter(path => modelFile.test(path) && (rawFiles.get(path) ?? 0) <= MAX_RAW_BYTES).slice(0, 400),
    images: usable.filter(path => imageFile.test(path) && (rawFiles.get(path) ?? 0) <= MAX_RAW_BYTES).slice(0, 3000)
  };
  return {
    city: {
      name: repo.name, fullName: repo.full_name, branch: repo.default_branch, sha,
      url: 'https://github.com/' + repo.full_name, files: files.slice(0, MAX_FILES),
      totalFiles: files.length, partial: truncated || files.length > MAX_FILES,
      isPrivate: repo.private === true,
      preview: {
        description: repo.description || '', website: repo.private ? null : projectWebsite(repo),
        pages: entryPages(paths), readme: readmePath(paths), stack: repositoryStack(paths), assets
      }
    },
    rawFiles
  };
}

export function githubApi(configuredToken?: string, localApps: ReadonlyMap<string, LocalPreview> = new Map(), publicHosts = '', publicMode = false) {
  const allowed = accessCheck(publicHosts);
  // A public deployment must never borrow the operator's GitHub CLI login.
  const getCredential = publicMode ? async () => configuredToken?.trim() || undefined : githubCredential(configuredToken);
  let activeToken: string | undefined;
  let handler = githubSession(undefined, localApps, publicMode);
  return async (request: IncomingMessage, response: ServerResponse) => {
    if (!allowed(request)) {
      response.writeHead(403, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify({ error: 'Open Codestead through its own address.' }));
      return;
    }
    const token = await getCredential();
    if (token !== activeToken) {
      activeToken = token;
      handler = githubSession(token, localApps, publicMode);
    }
    return handler(request, response);
  };
}

function githubSession(token: string | undefined, localApps: ReadonlyMap<string, LocalPreview>, publicMode: boolean) {
  const cache = new Map<string, { created: number; value: Promise<ApiResult> }>();

  async function githubResponse(
    path: string, options: { accept?: string; signal?: AbortSignal; anonymous?: boolean } = {}
  ): Promise<Response> {
    let response: Response;
    const authenticated = !!token && !options.anonymous;
    const signal = options.signal ?? AbortSignal.timeout(12_000);
    let url = new URL('https://api.github.com' + path);
    try {
      for (let redirects = 0; ; redirects++) {
        response = await fetch(url, {
          headers: {
            Accept: options.accept ?? 'application/vnd.github+json',
            'User-Agent': 'Codestead',
            'X-GitHub-Api-Version': '2022-11-28',
            ...(authenticated ? { Authorization: 'Bearer ' + token } : {})
          },
          redirect: 'manual', signal
        });
        if (![301, 302, 303, 307, 308].includes(response.status)) break;
        const location = response.headers.get('location');
        if (!location || redirects === 2) throw new Error();
        const next = new URL(location, url);
        if (next.origin !== 'https://api.github.com' || next.username || next.password) throw new Error();
        await response.body?.cancel();
        url = next;
      }
    } catch {
      throw new ApiError(502, 'Could not reach GitHub. Try again in a moment.');
    }
    if (response.status === 404) throw new ApiError(404, authenticated
      ? 'GitHub could not find this repository or revision. Check that the connected account has access.'
      : 'GitHub could not find this repository or revision. For a private repo, connect an account that has access.');
    if (response.status === 409) throw new ApiError(409, 'This repository is empty.');
    if (response.status === 401) throw new ApiError(401, 'GitHub rejected the credential. Reconnect your account.');
    if (response.status === 429 || (response.status === 403 &&
        (response.headers.get('x-ratelimit-remaining') === '0' || response.headers.has('retry-after')))) {
      throw new ApiError(429, 'GitHub is limiting requests. Try again later.');
    }
    if (response.status === 403) throw new ApiError(403, 'The connected account needs GitHub Contents read access. Organization repositories may also require SSO authorization.');
    if (!response.ok) throw new ApiError(502, 'GitHub could not complete this request.');
    return response;
  }

  async function get<T>(path: string, anonymous = false): Promise<T> {
    return (await githubResponse(path, { anonymous })).json() as Promise<T>;
  }

  async function loadTree(base: string, revision?: string): Promise<RepositorySnapshot> {
    const local = localApps.get(base.slice('/repos/'.length).toLowerCase());
    if (local && (!revision || revision === local.revision)) {
      try {
        const files = await localTree(local);
        const snapshot = repositorySnapshot({
          full_name: local.fullName, name: local.fullName.split('/')[1], default_branch: local.branch
        }, local.revision, files, false);
        if (snapshot.city.preview) snapshot.city.preview.localApp = local.url;
        return snapshot;
      } catch {
        // The configured checkout is unavailable. Try public GitHub instead.
      }
    }
    let repo: GithubRepo | undefined;
    try {
      let anonymous = false;
      const metadata = await get<GithubRepo>(base).catch(error => {
        if (!(error instanceof ApiError) || error.status !== 401) throw error;
        anonymous = true;
        return get<GithubRepo>(base, true);
      });
      repo = metadata;
      // Even if the server token can read it, visitors must not.
      if (publicMode && repo.private !== false) throw new ApiError(404, 'GitHub could not find a public repository with this name.');
      const canonicalBase = '/repos/' + repo.full_name;
      const head = await get<{ sha: string; commit: { tree: { sha: string } } }>(
        canonicalBase + '/commits/' + encodeURIComponent(revision ?? repo.default_branch), anonymous
      );
      const tree = await get<TreeResponse>(canonicalBase + '/git/trees/' + head.commit.tree.sha + '?recursive=1', anonymous);
      const blobs = tree.tree.filter(item => item.type === 'blob' && item.mode !== '120000');
      const snapshot = repositorySnapshot(repo, head.sha, new Map(blobs.map(file => [file.path, file.size ?? 0])), tree.truncated);
      if (repo.private) snapshot.blobIds = new Map(blobs.map(file => [file.path, file.sha]));
      return snapshot;
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 429 || repo?.private) throw error;
      const fullName = base.slice('/repos/'.length);
      const description = repo ?? { full_name: fullName, name: fullName.split('/')[1], default_branch: 'HEAD' };
      const archive = await publicArchive(description.full_name, revision).catch(problem => {
        if (problem instanceof PreviewError && problem.status === 404 && !repo) {
          throw new ApiError(404, 'GitHub could not find a public copy. For a private repo, connect an account that has access and retry.');
        }
        throw problem;
      });
      return repositorySnapshot(description, archive.sha, archive.files, archive.truncated);
    }
  }

  function fileReader(snapshot: RepositorySnapshot): RepoFileReader {
    if (!snapshot.city.isPrivate) return publicFileReader(snapshot.city.fullName, snapshot.city.sha);
    return async (path, signal) => {
      const sha = snapshot.blobIds?.get(path);
      if (!sha || !/^[a-f0-9]{40}$/i.test(sha)) throw new ApiError(404, 'File is unavailable in this revision.');
      const response = await githubResponse('/repos/' + snapshot.city.fullName + '/git/blobs/' + sha, {
        accept: 'application/vnd.github.raw+json', signal
      });
      if (!response.body) throw new ApiError(502, 'GitHub did not return this file.');
      return response.body.getReader();
    };
  }

  /*
   * Samples the history at evenly spaced commits (first commit, ..., current revision)
   * and records the first snapshot in which each current file exists. Two requests per
   * sample: the commit at a position, then its file tree.
   */
  async function loadHistory(base: string, city: CityData): Promise<History> {
    const first = await githubResponse(base + '/commits?sha=' + city.sha + '&per_page=1');
    const lastPage = /[?&]page=(\d+)>;\s*rel="last"/.exec(first.headers.get('link') ?? '')?.[1];
    const total = lastPage ? Number(lastPage) : (await first.json() as unknown[]).length;
    const samples = Math.max(1, Math.min(total, token ? 16 : 8));
    // Pages count from the newest commit, so page `total` is the first commit.
    const pages = [...new Set(Array.from({ length: samples }, (_, step) =>
      Math.round(total - (total - 1) * step / Math.max(1, samples - 1))))].sort((a, b) => b - a);
    const current = new Set(city.files.map(file => file.path));
    async function sample(page: number) {
      const isHead = page === 1;
      const [commit] = isHead ? [{ sha: city.sha }] as GitHubCommit[] : await get<GitHubCommit[]>(base + '/commits?sha=' + city.sha + '&per_page=1&page=' + page);
      if (!commit) return null;
      const detail = await get<GitHubCommit & { commit: { tree: { sha: string }; author?: { name?: string; date: string } } }>(base + '/commits/' + commit.sha + '?per_page=1');
      // GitHub answers 404 for git's empty tree, which an empty first commit points at.
      const tree = isHead ? null : detail.commit.tree.sha === EMPTY_TREE ? { sha: EMPTY_TREE, truncated: false, tree: [] }
        : await get<TreeResponse>(base + '/git/trees/' + detail.commit.tree.sha + '?recursive=1');
      const present = tree ? new Set(tree.tree.filter(item => item.type === 'blob').map(item => item.path)) : current;
      return {
        present,
        info: {
          sha: commit.sha, index: total - page + 1,
          date: detail.commit.author?.date ?? detail.commit.committer?.date ?? '',
          message: detail.commit.message.split(/\r?\n/, 1)[0].slice(0, 200),
          author: detail.commit.author?.name ?? ''
        }
      };
    }
    const results: Awaited<ReturnType<typeof sample>>[] = [];
    for (let start = 0; start < pages.length; start += 4) {
      results.push(...await Promise.all(pages.slice(start, start + 4).map(sample)));
    }
    // Samples run oldest first, so a file belongs to the first one that contains it.
    const born = new Set<string>();
    const snapshots: HistorySnapshot[] = [];
    for (const result of results) {
      if (!result) continue;
      const added = [...current].filter(path => !born.has(path) && result.present.has(path)).sort();
      for (const path of added) born.add(path);
      snapshots.push({ ...result.info, added });
    }
    return { total, snapshots };
  }

  async function loadActivity(base: string, city: CityData): Promise<Activity> {
    const response = await githubResponse(
      base + '/commits?sha=' + city.sha + '&per_page=' + COMMIT_WINDOW
    );
    const commits = await response.json() as GitHubCommit[];
    const remaining = response.headers.get('x-ratelimit-remaining');
    const limit = remaining === null || !/^\d+$/.test(remaining)
      ? commits.length
      : Math.min(commits.length, Math.max(0, Number(remaining) - REST_REQUEST_RESERVE));
    const timeline: CityCommit[] = commits.map(item => ({
      sha: item.sha,
      message: item.commit.message.split(/\r?\n/, 1)[0].slice(0, 500),
      date: item.commit.author?.date ?? item.commit.committer?.date ?? '',
      paths: null,
      partial: false
    }));
    const currentPaths = new Set(city.files.map(file => file.path));
    const counts: Record<string, number> = Object.create(null);
    let scanned = 0;
    let incompleteCommit = false;
    let lastFailure: unknown;
    let rateLimited = false;
    const batchSize = token ? 5 : 3;
    for (let index = 0; index < limit && !rateLimited; index += batchSize) {
      const results = await Promise.allSettled(commits.slice(index, Math.min(index + batchSize, limit)).map(commit =>
        get<{ files?: CommitFile[] }>(base + '/commits/' + commit.sha + '?per_page=100')
      ));
      for (const [offset, result] of results.entries()) {
        if (result.status === 'rejected') {
          lastFailure = result.reason;
          rateLimited ||= result.reason instanceof ApiError && result.reason.status === 429;
          continue;
        }
        const files = result.value.files ?? [];
        scanned++;
        const summary = timeline[index + offset];
        summary.partial = files.length >= 100;
        incompleteCommit ||= summary.partial;
        const touched = new Set(files.flatMap(file =>
          [file.filename, file.previous_filename].filter((path): path is string => !!path && currentPaths.has(path))
        ));
        summary.paths = [...touched].sort();
        for (const path of touched) counts[path] = (counts[path] ?? 0) + 1;
      }
    }
    if (!scanned && lastFailure) throw lastFailure;
    return { counts, commits: timeline, scanned, available: commits.length, partial: incompleteCommit || scanned < commits.length };
  }

  async function loadImports(city: CityData, path: string, readFile: RepoFileReader): Promise<Dependencies> {
    const file = city.files.find(candidate => candidate.path === path);
    if (!file || !isDependencySource(path)) throw new ApiError(422, 'Choose a mapped JavaScript or TypeScript file.');
    if (file.size > MAX_SOURCE_BYTES) throw new ApiError(422, 'Dependency View supports source files up to 256 KB.');
    try {
      const reader = await readFile(path, AbortSignal.timeout(12_000));
      const decoder = new TextDecoder();
      let size = 0;
      let source = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > MAX_SOURCE_BYTES) {
          await reader.cancel();
          throw new ApiError(422, 'Dependency View supports source files up to 256 KB.');
        }
        source += decoder.decode(value, { stream: true });
      }
      return resolveDependencies(path, source + decoder.decode(), new Set(city.files.map(item => item.path)));
    } catch (error) {
      if (error instanceof ApiError || error instanceof PreviewError) throw error;
      throw new ApiError(502, 'Could not read the source from GitHub.');
    }
  }

  function cached<T extends ApiResult>(key: string, load: () => Promise<T>) {
    const previous = cache.get(key);
    if (previous && Date.now() - previous.created < CACHE_TIME) return previous.value as Promise<T>;
    const value = load();
    cache.set(key, { created: Date.now(), value });
    if (cache.size > 48) {
      const oldest = cache.keys().next().value;
      if (oldest) cache.delete(oldest);
    }
    void value.catch(() => {
      if (cache.get(key)?.value === value) cache.delete(key);
    });
    return value;
  }

  return async (request: IncomingMessage, response: ServerResponse) => {
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.setHeader('Cache-Control', 'no-store');
    try {
      if (request.method !== 'GET') {
        response.setHeader('Allow', 'GET');
        throw new ApiError(405, 'This endpoint accepts GET requests.');
      }
      const url = new URL(request.url ?? '/', 'http://localhost');
      if (url.searchParams.has('auth')) {
        response.end(JSON.stringify({ connected: Boolean(token) }));
        return;
      }
      const repo = repoFromInput(url.searchParams.get('repo') ?? '');
      if (!repo) throw new ApiError(400, 'Enter a GitHub repository link or owner/repo.');
      const base = '/repos/' + repo.owner + '/' + repo.repo;
      const key = base.toLowerCase();
      const revision = url.searchParams.get('rev')?.toLowerCase();
      if (revision !== undefined && !/^[a-f0-9]{40}$/.test(revision)) throw new ApiError(400, 'Invalid Git revision.');
      const snapshot = await cached(key + '/tree/' + (revision ?? 'latest'), () => loadTree(base, revision));
      const { city, rawFiles } = snapshot;
      const readFile = fileReader(snapshot);
      const pinnedKey = key + '/tree/' + city.sha;
      if (!revision && !cache.has(pinnedKey)) void cached(pinnedKey, async () => snapshot);
      if (url.searchParams.has('readme')) {
        if (!city.preview?.readme) throw new ApiError(404, 'This repository has no README in the returned tree.');
        const path = city.preview.readme;
        const data = await cached(key + '/readme/' + city.sha, () => repositoryReadme(city.fullName, city.sha, path, readFile));
        response.end(JSON.stringify(data));
        return;
      }
      // Raw bytes of one file at the pinned revision, for models, textures and images.
      const rawPath = url.searchParams.get('raw');
      if (rawPath !== null) {
        const size = rawFiles.get(rawPath);
        if (size === undefined || !(modelFile.test(rawPath) || imageFile.test(rawPath) || /\.(?:mtl|bin)$/i.test(rawPath))) {
          throw new ApiError(404, 'Choose a model, texture or image from this repository.');
        }
        if (size > MAX_RAW_BYTES) throw new ApiError(413, 'This file is larger than 25 MB.');
        if (!revision) throw new ApiError(400, 'Raw files need a pinned revision.');
        const reader = await readFile(rawPath, AbortSignal.timeout(30_000));
        const extension = rawPath.split('.').at(-1)!.toLowerCase();
        response.setHeader('Content-Type', rawTypes[extension] ?? 'application/octet-stream');
        response.setHeader('Cache-Control', 'private, max-age=86400, immutable');
        response.setHeader('X-Content-Type-Options', 'nosniff');
        response.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            response.write(value);
          }
        } catch {
          response.destroy();
          return;
        }
        response.end();
        return;
      }
      const previewPage = url.searchParams.get('page');
      if (previewPage !== null) {
        if (!/\.html?$/i.test(previewPage) || !rawFiles.has(previewPage)) throw new ApiError(404, 'Choose an available HTML entry point.');
        const data = await cached(key + '/page/' + city.sha + '/' + previewPage, () =>
          renderRepositoryPage(city.fullName, city.sha, previewPage, rawFiles, readFile));
        response.end(JSON.stringify(data));
        return;
      }
      const outline = url.searchParams.get('outline');
      if (outline !== null) {
        if (!city.preview?.pages.includes(outline)) throw new ApiError(404, 'Choose an available HTML entry point.');
        const data = await cached(key + '/outline/' + city.sha + '/' + outline, () => pageOutline(city.fullName, city.sha, outline, readFile));
        response.end(JSON.stringify(data));
        return;
      }
      const sourceFile = url.searchParams.get('sourceFile');
      if (sourceFile !== null) {
        if (!city.files.some(file => file.path === sourceFile)) throw new ApiError(404, 'Choose a file from this repository.');
        const data = await cached(key + '/source/' + city.sha + '/' + sourceFile, () => repositoryReadme(city.fullName, city.sha, sourceFile, readFile));
        response.end(JSON.stringify(data));
        return;
      }
      if (url.searchParams.has('frame')) {
        const website = city.preview?.website?.url;
        response.end(JSON.stringify({ frameable: website ? await canFrame(website) : false }));
        return;
      }
      if (url.searchParams.has('history')) {
        if (!revision) throw new ApiError(400, 'History needs a pinned revision.');
        if (city.preview?.localApp) throw new ApiError(404, 'History is unavailable for local checkouts.');
        const data = await cached(key + '/history/' + city.sha, () => loadHistory(base, city));
        response.end(JSON.stringify(data));
        return;
      }
      const imports = url.searchParams.get('imports');
      if (imports !== null) {
        const data = await cached(key + '/imports/' + city.sha + '/' + imports, () => loadImports(city, imports, readFile));
        response.end(JSON.stringify(data));
        return;
      }
      if (!url.searchParams.has('activity')) {
        response.end(JSON.stringify(city));
        return;
      }
      if (url.searchParams.get('activity') !== city.sha) {
        throw new ApiError(409, 'This map revision has changed. Reload the repository.');
      }
      const activity = await cached(key + '/activity/' + city.sha, () => loadActivity(base, city));
      response.end(JSON.stringify(activity));
    } catch (error) {
      const known = error instanceof ApiError || error instanceof PreviewError;
      response.statusCode = known ? error.status : 500;
      response.end(JSON.stringify({ error: known ? error.message : 'Could not load repository data.' }));
    }
  };
}
