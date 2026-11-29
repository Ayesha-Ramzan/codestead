import { repoFromInput, type CameraView, type CityData, type CityFile, type Position } from './model';

export const categories = [
  { id: 'all', label: 'All' },
  { id: 'source', label: 'Source' },
  { id: 'tests', label: 'Tests' },
  { id: 'docs', label: 'Docs' }
] as const;

export type FileFilter = typeof categories[number]['id'];
type FileKind = Exclude<FileFilter, 'all'> | 'other';

const scripts = /\.(?:(?:[cm]?[jt]s)|[jt]sx)$/i;
const source = /\.(?:vue|svelte|astro|css|scss|sass|less|html|py|rb|go|rs|java|kt|kts|swift|c|cpp|h|hpp|cs|php|lua|exs?|sh|sql|dart|scala|zig)$/i;
const testDirectory = /(?:^|\/)(?:__tests__|tests?|specs?|e2e)(?:\/|$)/i;
const testName = /(?:\.(?:test|spec)\.|(?:^|\/)(?:test|spec)(?:\.|_)|_test\.)/i;
const documentation = /(?:^|\/)(?:docs?|documentation)\/|\.(?:mdx?|rst|adoc)$|(?:^|\/)(?:readme|license|changelog)(?:\.|$)/i;
const readme = /(?:^|\/)readme(?:\.(?:mdx?|rst|txt|adoc))?$/i;
const entry = /(?:^|\/)(?:(?:index|main|app|server)\.(?:[cm]?[jt]s|[jt]sx|py|go|rs|java)|__main__\.py|main\.dart)$/i;
const firstEntry = /(?:^|\/)(?:main|__main__)\./i;

export function isDependencySource(path: string) {
  return scripts.test(path);
}

export function fileKind(path: string): FileKind {
  if (testDirectory.test(path) || testName.test(path)) return 'tests';
  if (documentation.test(path)) return 'docs';
  if (scripts.test(path) || source.test(path)) return 'source';
  return 'other';
}

interface TourStop {
  title: string;
  path: string;
  description: string;
}

function bestMatch(files: CityFile[], score: (path: string) => number) {
  let best: CityFile | undefined;
  let bestScore = 0;
  for (const file of files) {
    const value = score(file.path);
    if (value > bestScore) {
      best = file;
      bestScore = value;
    }
  }
  return best?.path;
}

export function makeTour(files: CityFile[]): TourStop[] {
  const stops: TourStop[] = [];
  const docs = bestMatch(files, path => {
    if (readme.test(path)) return path.includes('/') ? 70 - path.split('/').length : 100;
    return fileKind(path) === 'docs' && !/(?:^|\/)(?:license|changelog)/i.test(path) ? 10 : 0;
  });
  const start = bestMatch(files, path => {
    if (fileKind(path) !== 'source') return 0;
    if (entry.test(path)) {
      return 70 + (firstEntry.test(path) ? 10 : 0) + (/^(?:src|app|lib)\//.test(path) ? 3 : 0) - path.split('/').length;
    }
    return /^(?:src|app|lib)\//.test(path) ? 15 : 10;
  });
  const tests = bestMatch(files, path => {
    if (fileKind(path) !== 'tests' || documentation.test(path)) return 0;
    return (testName.test(path) ? 20 : 15) - Math.min(path.split('/').length, 10);
  });
  if (docs) stops.push({
    title: 'Start with the docs', path: docs,
    description: readme.test(docs) ? 'Read the project overview and look for setup instructions.' : 'Open the documentation to get oriented.'
  });
  if (start) stops.push({
    title: entry.test(start) ? 'Explore a likely entry point' : 'Find the source code', path: start,
    description: entry.test(start) ? 'This filename follows a common entry-point convention. Open it to see how the app starts.' : 'Open a source file and look at the nearby files in its district.'
  });
  if (tests) stops.push({
    title: 'See how it is tested', path: tests,
    description: 'Open a test to see which behavior the project checks.'
  });
  return stops;
}

interface SharedView {
  repo: string | null;
  revision: string | null;
  path: string | null;
  camera: CameraView | null;
}

function readPosition(value: unknown): value is Position {
  return Array.isArray(value) && value.length === 3 &&
    value.every(number => Number.isFinite(number) && Math.abs(number) <= 10_000);
}

const reserved = new Set(['api', 'assets', 'src', 'node_modules', 'public', '@vite', '@id', '@fs', '@react-refresh']);

/** `/owner/repo` (also with a github.com/ prefix or extra GitHub path) opens that repository. */
export function repoFromPath(pathname: string) {
  let parts = pathname.split('/').filter(Boolean);
  if (parts[0] === 'https:' || parts[0] === 'http:') parts = parts.slice(1);
  if (parts[0]?.toLowerCase() === 'github.com') parts = parts.slice(1);
  if (parts.length < 2 || reserved.has(parts[0]) || parts[0].includes('.')) return null;
  const repo = repoFromInput(parts[0] + '/' + parts[1]);
  return repo ? repo.owner + '/' + repo.repo : null;
}

export function readSharedView(url: URL): SharedView {
  const repo = url.searchParams.get('repo') ?? repoFromPath(url.pathname);
  const revision = url.searchParams.get('rev');
  let camera: CameraView | null = null;
  try {
    const decoded = JSON.parse(url.searchParams.get('camera') ?? 'null') as { position?: unknown; target?: unknown } | null;
    const position = decoded?.position;
    const target = decoded?.target;
    if (readPosition(position) && readPosition(target) &&
      Math.hypot(...position.map((value, index) => value - target[index])) >= 1) {
      camera = { position, target };
    }
  } catch {
    // A link with an invalid camera still opens the repository.
  }
  return {
    repo, revision: revision && /^[a-f0-9]{40}$/i.test(revision) ? revision : null,
    path: url.searchParams.get('file'), camera
  };
}

export function shareUrl(base: string, city: CityData, path: string | null, camera: CameraView | null) {
  const url = new URL(base);
  url.pathname = '/';
  for (const field of ['repo', 'rev', 'file', 'camera']) url.searchParams.delete(field);
  if (city.sha) {
    url.searchParams.set('repo', city.fullName);
    url.searchParams.set('rev', city.sha);
  }
  if (path) url.searchParams.set('file', path);
  if (camera) url.searchParams.set('camera', JSON.stringify(camera, (_key, value: unknown) =>
    typeof value === 'number' ? Math.round(value * 1e5) / 1e5 : value
  ));
  return url.href;
}
