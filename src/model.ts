export interface CityFile {
  path: string;
  size: number;
}

export interface CityData {
  name: string;
  fullName: string;
  branch: string;
  sha: string;
  url: string;
  files: CityFile[];
  totalFiles: number;
  partial: boolean;
  isPrivate?: boolean;
  preview?: PreviewInfo;
}

export interface PreviewInfo {
  description: string;
  website: { url: string; label: string } | null;
  pages: string[];
  readme: string | null;
  stack: string[];
  localApp?: string;
  assets?: { models: string[]; images: string[] };
}

export interface RenderedPreview {
  html: string;
  bundled: boolean;
}

export interface RepositoryReadme {
  text: string;
  partial: boolean;
}

export interface PageOutline {
  title: string;
  headings: string[];
  intro: string;
}

export interface Activity {
  counts: Record<string, number>;
  commits: CityCommit[];
  scanned: number;
  available: number;
  partial: boolean;
}

export interface CityCommit {
  sha: string;
  message: string;
  date: string;
  paths: string[] | null;
  partial: boolean;
}

export interface HistorySnapshot {
  sha: string;
  date: string;
  message: string;
  author: string;
  /** Position in the full history, 1 = first commit. */
  index: number;
  /** Current files that first appear in this snapshot. */
  added: string[];
}

export interface History {
  total: number;
  snapshots: HistorySnapshot[];
}

export interface Dependencies {
  paths: string[];
  unresolved: number;
}

export type Position = [number, number, number];

export interface CameraView {
  position: Position;
  target: Position;
}

export const MAX_FILES = 1600;
export const COMMIT_WINDOW = 30;

export function districtOf(path: string) {
  const separator = path.lastIndexOf('/');
  return separator < 0 ? '(root)' : path.slice(0, separator);
}

export function repoFromInput(input: string) {
  const value = input.trim();
  const url = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/?#]+)\/([^/?#]+)(?:[/?#].*)?$/i.exec(value);
  const shorthand = /^([^/]+)\/([^/]+)$/.exec(value);
  const match = url ?? shorthand;
  if (!match) return null;
  const owner = match[1];
  const repo = match[2].replace(/\.git$/i, '');
  if (!/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(owner) ||
      !/^[A-Za-z0-9_.-]{1,100}$/.test(repo) || repo === '.' || repo === '..') return null;
  return { owner, repo };
}

export function fileSize(bytes: number) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

export function githubFileUrl(city: CityData, path: string) {
  return city.url + '/blob/' + city.sha + '/' + path.split('/').map(encodeURIComponent).join('/');
}
