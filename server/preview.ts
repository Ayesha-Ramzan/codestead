import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, transform, type Loader, type Plugin } from 'esbuild';
import { defaultTreeAdapter as adapter, parse, parseFragment, serialize, type DefaultTreeAdapterMap } from 'parse5';
import type { PageOutline, RenderedPreview, RepositoryReadme } from '../src/model';
import { browserRuntime } from './browserRuntimes';

export class PreviewError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const MAX_ASSET_BYTES = 5 * 1024 * 1024;
const MAX_PREVIEW_BYTES = 12 * 1024 * 1024;
const MAX_ASSETS = 220;
const MAX_README_BYTES = 60 * 1024;
const htmlAliases = ['index.html', 'index.htm'];
const entryFolders = ['', 'dist', 'out', 'build', 'public', 'web', 'frontend', 'client', 'static', 'site', 'docs', 'www', 'demo', 'examples'];
const modules = ['.js', '.jsx', '.ts', '.tsx', '.mjs', '.mts', '.cjs', '.css', '.json'];
const localRuntimes = /^(?:react(?:\/jsx(?:-dev)?-runtime)?|react-dom(?:\/client)?)$/;
const types: Record<string, string> = {
  '.png': 'image/png', '.apng': 'image/apng', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.ttf': 'font/ttf', '.otf': 'font/otf', '.eot': 'application/vnd.ms-fontobject', '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav'
};
const loaders: Record<string, Loader> = {
  '.js': 'js', '.mjs': 'js', '.cjs': 'js', '.jsx': 'jsx', '.ts': 'ts', '.mts': 'ts',
  '.tsx': 'tsx', '.css': 'css', '.json': 'json', '.txt': 'text'
};

// HTML inside these folders is test data or a server-side template, not the app.
const notAnApp = /(?:^|\/)(?:tests?|__tests__|specs?|fixtures?|coverage|templates|node_modules|vendor)\//i;

export function entryPages(paths: Set<string>) {
  const primary = entryFolders.flatMap(folder => htmlAliases.map(name => folder ? folder + '/' + name : name))
    .filter(path => paths.has(path));
  const extra = Array.from(paths).filter(path => /\.html?$/i.test(path) &&
    path.split('/').length <= 5 && !primary.includes(path) && !notAnApp.test(path))
    .sort((a, b) => Number(!htmlAliases.includes(posix.basename(a))) - Number(!htmlAliases.includes(posix.basename(b))) ||
      a.split('/').length - b.split('/').length || a.localeCompare(b));
  return [...primary, ...extra].slice(0, 8);
}

export function readmePath(paths: Set<string>) {
  const matches = Array.from(paths).filter(path => /^(?:(?:docs|\.github|\.gitlab)\/)?readme(?:\.[^/]+)?$/i.test(path));
  return matches.sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b))[0] ?? null;
}

export function repositoryStack(paths: Set<string>) {
  const stack = new Set<string>();
  const names = Array.from(paths);
  if (names.some(path => /(^|\/)next\.config\./.test(path))) stack.add('Next.js');
  if (names.some(path => /(^|\/)vite\.config\./.test(path))) stack.add('Vite');
  if (names.some(path => /\.[jt]sx$/i.test(path))) stack.add('JSX / TSX');
  if (names.some(path => /(^|\/)(?:pyproject\.toml|requirements\.txt|manage\.py)$/.test(path))) stack.add('Python');
  if (names.some(path => /(^|\/)pubspec\.yaml$/.test(path))) stack.add('Flutter');
  if (names.some(path => /(^|\/)Cargo\.toml$/.test(path))) stack.add('Rust');
  if (names.some(path => /(^|\/)go\.mod$/.test(path))) stack.add('Go');
  if (names.some(path => /(^|\/)package\.json$/.test(path))) stack.add('Node.js');
  return [...stack];
}

function fileUrl(repo: string, sha: string, file: string) {
  return 'https://raw.githubusercontent.com/' + repo + '/' + sha + '/' + file.split('/').map(encodeURIComponent).join('/');
}

export type RepoFileReader = (path: string, signal: AbortSignal) => Promise<ReadableStreamDefaultReader<Uint8Array>>;

export function publicFileReader(repo: string, sha: string): RepoFileReader {
  return (path, signal) => fetchRaw(repo, sha, path, signal);
}

async function fetchRaw(repo: string, sha: string, path: string, signal: AbortSignal) {
  try {
    const response = await fetch(fileUrl(repo, sha, path), { redirect: 'error', signal });
    if (!response.ok || !response.body) throw new PreviewError(502, 'GitHub could not return ' + path + '.');
    return response.body.getReader();
  } catch (problem) {
    if (problem instanceof PreviewError) throw problem;
    throw new PreviewError(502, 'Could not read public files from GitHub.');
  }
}

export async function repositoryReadme(
  repo: string, sha: string, path: string, readFile = publicFileReader(repo, sha)
): Promise<RepositoryReadme> {
  const reader = await readFile(path, AbortSignal.timeout(10_000));
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return { text: text + decoder.decode(), partial: false };
      const remaining = MAX_README_BYTES - size;
      if (value.length > remaining) {
        text += decoder.decode(value.subarray(0, remaining));
        await reader.cancel();
        return { text, partial: true };
      }
      size += value.length;
      text += decoder.decode(value, { stream: true });
    }
  } catch {
    throw new PreviewError(502, 'Could not read the repository file.');
  }
}

type Node = DefaultTreeAdapterMap['node'];
type Element = DefaultTreeAdapterMap['element'];
type Parent = DefaultTreeAdapterMap['parentNode'];
type Child = DefaultTreeAdapterMap['childNode'];

function attr(element: Element, name: string) {
  return element.attrs.find(item => item.name === name)?.value;
}

function put(element: Element, name: string, value: string) {
  const attribute = element.attrs.find(item => item.name === name);
  if (attribute) attribute.value = value;
  else element.attrs.push({ name, value });
}

function remove(element: Element, ...names: string[]) {
  element.attrs = element.attrs.filter(item => !names.includes(item.name));
}

function textOf(element: Element) {
  return element.childNodes.map(node => adapter.isTextNode(node) ? node.value : '').join('');
}

function replaceContent(element: Element, content: string) {
  for (const child of [...element.childNodes]) adapter.detachNode(child);
  adapter.insertText(element, content);
}

function walk(node: Node, result: Element[]) {
  if (adapter.isElementNode(node)) result.push(node);
  if ('childNodes' in node) for (const child of node.childNodes) walk(child, result);
}

function visibleText(node: Node): string {
  if (adapter.isTextNode(node)) return node.value;
  if (adapter.isElementNode(node) && ['script', 'style', 'template'].includes(node.tagName)) return '';
  return 'childNodes' in node ? node.childNodes.map(visibleText).join('') : '';
}

export async function pageOutline(repo: string, sha: string, path: string, readFile?: RepoFileReader): Promise<PageOutline> {
  const source = await repositoryReadme(repo, sha, path, readFile);
  const elements: Element[] = [];
  walk(parse(source.text), elements);
  const read = (element: Element) => visibleText(element).replace(/\s+/g, ' ').trim();
  const headings = [...new Set(elements.filter(element => /^h[1-3]$/.test(element.tagName))
    .map(read).filter(value => value && value.length <= 180))].slice(0, 6);
  const title = elements.find(element => element.tagName === 'title');
  const intro = elements.filter(element => element.tagName === 'p').map(read).find(value => value.length >= 35);
  return { title: title ? read(title).slice(0, 180) : '', headings, intro: intro?.slice(0, 360) ?? '' };
}

function localPath(specifier: string, importer: string, files: Map<string, number>, tryModule = false) {
  if (/^[\w+.-]+:|^\/\//.test(specifier)) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(specifier.split(/[?#]/, 1)[0]);
  } catch {
    return null;
  }
  if (!decoded || decoded.includes('\0') || decoded.includes('\\')) return null;
  const absolute = decoded.startsWith('/');
  const relative = decoded.replace(/^\/+/, '');
  const fromIndex = posix.normalize(posix.join(posix.dirname(importer), relative));
  const choices = absolute
    ? [fromIndex, posix.normalize(relative), posix.normalize('public/' + relative)]
    : [fromIndex];
  for (const path of choices) {
    if (path === '..' || path.startsWith('../')) continue;
    const candidates = tryModule
      ? [path, ...modules.map(ext => path + ext), ...modules.map(ext => posix.join(path, 'index' + ext))]
      : [path];
    const candidate = candidates.find(item => files.has(item));
    if (candidate) return candidate;
  }
  return null;
}

function safeClosingTag(content: string, tag: string) {
  return content.replace(new RegExp('</' + tag, 'gi'), match => '<\\/' + match.slice(2));
}

async function removeLooseAssetCopies(
  source: string, elements: Element[], page: string, files: Map<string, number>,
  read: (path: string) => Promise<Buffer>
) {
  const edits: { start: number; end: number }[] = [];
  for (const element of elements) {
    const location = element.sourceCodeLocation;
    const script = element.tagName === 'script';
    const stylesheet = element.tagName === 'link' && attr(element, 'rel')?.toLowerCase().split(/\s+/).includes('stylesheet');
    if (!location || (!script && !stylesheet) || (script && !location.endTag)) continue;
    const url = attr(element, script ? 'src' : 'href');
    if (!url) continue;
    const start = location.endOffset;
    const remaining = source.slice(start);
    // Only check loose text after an already closed asset tag.
    // Ordinary pages continue with a new tag or whitespace.
    if (!/^\s*[^\s<]/.test(remaining)) continue;
    const boundary = (script ? /<\/script\s*>/i : /<\/head\s*>/i).exec(remaining);
    if (!boundary || boundary.index === 0) continue;
    const loose = remaining.slice(0, boundary.index).replace(/\s/g, '');
    if (!loose) continue;
    const path = localPath(url, page, files);
    if (!path) continue;
    const linked = (await read(path)).toString('utf8').replace(/\s/g, '');
    if (loose === linked) {
      edits.push({ start, end: start + boundary.index + (script ? boundary[0].length : 0) });
    }
  }
  // Repair the original bytes before the HTML parser can interpret
  // markup in loose JavaScript template strings as real page elements.
  return edits.sort((a, b) => b.start - a.start).reduce((html, edit) =>
    html.slice(0, edit.start) + html.slice(edit.end), source);
}

export function isBuildTemplate(source: string, elements: Element[]) {
  if (source.includes('<%')) return true;
  const mount = elements.find(element => ['root', 'app', '__next', 'svelte'].includes(attr(element, 'id') ?? ''));
  const body = elements.find(element => element.tagName === 'body');
  return Boolean(mount && body && !visibleText(mount).trim() && !visibleText(body).trim());
}

export async function renderRepositoryPage(
  repo: string, sha: string, page: string, files: Map<string, number>, readFile = publicFileReader(repo, sha)
): Promise<RenderedPreview> {
  if (!/\.html?$/i.test(page) || !files.has(page)) throw new PreviewError(404, 'No preview page exists at that path.');
  const signal = AbortSignal.timeout(22_000);
  const assets = new Map<string, Promise<Buffer>>();
  let bytes = 0;
  let bundled = false;

  function read(path: string) {
    const existing = assets.get(path);
    if (existing) return existing;
    if (assets.size >= MAX_ASSETS || (files.get(path) ?? Infinity) > MAX_ASSET_BYTES) {
      throw new PreviewError(422, 'This app exceeds the source preview limits.');
    }
    const pending = (async () => {
      const reader = await readFile(path, signal);
      const chunks: Uint8Array[] = [];
      let length = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) return Buffer.concat(chunks, length);
        bytes += value.length;
        length += value.length;
        if (bytes > MAX_PREVIEW_BYTES || length > MAX_ASSET_BYTES) {
          await reader.cancel();
          throw new PreviewError(422, 'This app exceeds the source preview limits.');
        }
        chunks.push(value);
      }
    })();
    assets.set(path, pending);
    return pending;
  }

  async function compile(contents: string, wrapper: 'css' | 'js') {
    const input = 'preview.' + wrapper;
    const plugin: Plugin = { name: 'public-repository-files', setup(context) {
      context.onResolve({ filter: /^virtual:/ }, args => {
        if (args.kind === 'entry-point') return { path: input, namespace: 'preview' };
      });
      context.onResolve({ filter: /.*/, namespace: 'preview' }, args => resolve(args.path, page, args.kind));
      context.onResolve({ filter: /.*/, namespace: 'repo' }, args => resolve(args.path, args.importer, args.kind));
      function resolve(path: string, importer: string, kind: string) {
        if (/^data:/i.test(path) && kind === 'url-token') return { path, external: true };
        if (localRuntimes.test(path)) return { path: fileURLToPath(import.meta.resolve(path)), namespace: 'file' };
        const file = (path.startsWith('.') || path.startsWith('/') || kind === 'url-token' || kind === 'import-rule')
          ? localPath(path, importer, files, kind !== 'url-token') : null;
        // A stylesheet can point at formats the preview cannot inline. Drop that one
        // reference so the rest of the page still renders.
        if (file && kind === 'url-token' && !types[posix.extname(file).toLowerCase()] && !loaders[posix.extname(file).toLowerCase()]) {
          return { path: 'data:text/css,', external: true };
        }
        if (file) return { path: file, namespace: 'repo' };
        if (kind === 'url-token' || (kind === 'import-rule' && /^(?:https?:)?\/\//i.test(path))) {
          return { path: 'data:text/css,', external: true };
        }
        return { errors: [{ text: 'Preview cannot load ' + path + ' from ' + importer + '.' }] };
      }
      context.onLoad({ filter: /.*/, namespace: 'preview' }, () => ({ contents, loader: wrapper }));
      context.onLoad({ filter: /.*/, namespace: 'repo' }, async args => {
        const ext = posix.extname(args.path).toLowerCase();
        const loader = loaders[ext] ?? (types[ext] ? 'dataurl' : null);
        if (!loader) return { errors: [{ text: 'Preview does not support ' + args.path + '.' }] };
        try {
          return { contents: await read(args.path), loader };
        } catch (problem) {
          // A missing image or font must not stop the page; code and styles still must load.
          if (loader === 'dataurl') return { contents: new Uint8Array(), loader };
          throw problem;
        }
      });
    } };
    try {
      const result = await build({
        entryPoints: ['virtual:' + input], plugins: [plugin], bundle: true, write: false,
        outdir: 'preview-output', platform: 'browser', format: 'esm', target: 'es2020', minify: true,
        jsx: 'automatic', logLevel: 'silent', define: {
          'process.env.NODE_ENV': '"production"', 'import.meta.env.DEV': 'false',
          'import.meta.env.PROD': 'true', 'import.meta.env.MODE': '"production"'
        }
      });
      return {
        js: result.outputFiles.find(file => file.path.endsWith('.js'))?.text ?? '',
        css: result.outputFiles.find(file => file.path.endsWith('.css'))?.text ?? ''
      };
    } catch (problem) {
      const message = problem instanceof Error && 'errors' in problem &&
        Array.isArray(problem.errors) && typeof problem.errors[0]?.text === 'string'
        ? problem.errors[0].text : 'The source requires a build this preview cannot reproduce.';
      throw new PreviewError(422, message.slice(0, 360));
    }
  }

  async function assetUrl(value: string, importer: string) {
    if (/^data:(?:image|font|audio|video)\//i.test(value)) return value;
    const path = localPath(value, importer, files);
    const type = path && types[posix.extname(path).toLowerCase()];
    if (!path || !type) return null;
    const contents = await read(path).catch(() => null);
    if (!contents) return null;
    return 'data:' + type + ';base64,' + contents.toString('base64');
  }

  const source = (await read(page)).toString('utf8').replaceAll('%PUBLIC_URL%', '.')
    .replace(/(<\/html\s*>)\s*\uFFFD[\s\uFFFD]*$/i, '$1');
  let document = parse(source, { sourceCodeLocationInfo: true });
  let elements: Element[] = [];
  walk(document, elements);
  const repaired = await removeLooseAssetCopies(source, elements, page, files, read);
  if (repaired !== source) {
    document = parse(repaired);
    elements = [];
    walk(document, elements);
  }
  const head = elements.find(element => element.tagName === 'head')!;
  const body = elements.find(element => element.tagName === 'body')!;
  const deferred: Element[] = [];
  const policy = parseFragment(
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; ' +
    'style-src \'unsafe-inline\' data:; img-src data:; font-src data:; media-src data:; ' +
    'connect-src \'none\'; base-uri \'none\'; form-action \'none\'">' +
    '<meta name="referrer" content="no-referrer">'
  );
  const first = head.childNodes[0];
  for (const child of [...policy.childNodes]) {
    adapter.detachNode(child);
    if (first) adapter.insertBefore(head, child, first);
    else adapter.appendChild(head, child);
  }
  const runtime = adapter.createElement('script', head.namespaceURI, []);
  replaceContent(runtime, `(() => {
    for (const name of ['localStorage', 'sessionStorage']) {
      const values = new Map();
      Object.defineProperty(window, name, { configurable: true, value: {
        get length() { return values.size; },
        key(index) { return Array.from(values.keys())[index] ?? null; },
        getItem(key) { return values.get(String(key)) ?? null; },
        setItem(key, value) { values.set(String(key), String(value)); },
        removeItem(key) { values.delete(String(key)); },
        clear() { values.clear(); }
      } });
    }
    function report(message) {
      window.parent.postMessage({ kind: 'repo-preview-error', message: String(message).slice(0, 280) }, '*');
    }
    window.addEventListener('error', event => { if (event.message) report(event.message); });
    window.addEventListener('unhandledrejection', event => report(event.reason?.message ?? event.reason));
    window.addEventListener('load', () => {
      setTimeout(() => {
        const body = document.body;
        const measured = [...body.children].some(element =>
          !['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(element.tagName) &&
          element.getBoundingClientRect().height > 2 && getComputedStyle(element).visibility !== 'hidden');
        const text = [...body.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
        if (!measured && !text) window.parent.postMessage({ kind: 'repo-preview-empty' }, '*');
      }, 2400);
    });
  })();`);
  if (first) adapter.insertBefore(head, runtime, first);
  else adapter.appendChild(head, runtime);
  function stylesheet(parent: Parent, css: string, before?: Child) {
    if (!css) return;
    const style = adapter.createElement('style', head.namespaceURI, []);
    replaceContent(style, safeClosingTag(css, 'style'));
    if (before) adapter.insertBefore(parent, style, before);
    else adapter.appendChild(parent, style);
  }

  let internalNavigation = false;
  let executable = false;
  function linkedPage(href: string) {
    const direct = localPath(href, page, files);
    if (direct && /\.html?$/i.test(direct)) return direct;
    if (!href.startsWith('#') && !/^[\w+.-]+:|^\/\//.test(href)) {
      const route = href.split(/[?#]/, 1)[0];
      if (route) return localPath(route.replace(/\/$/, '') + '/index.html', page, files);
    }
    return null;
  }

  for (const element of elements) {
    const tag = element.tagName.toLowerCase();
    if (['base', 'iframe', 'object', 'embed', 'template', 'noscript'].includes(tag) ||
        (tag === 'meta' && (!!attr(element, 'http-equiv') || attr(element, 'name') === 'referrer'))) {
      adapter.detachNode(element);
      continue;
    }
    remove(element, 'ping', 'srcset', 'integrity', 'crossorigin', 'srcdoc', 'nonce', 'autofocus');
    if (tag === 'script') {
      const type = (attr(element, 'type') ?? '').toLowerCase();
      const src = attr(element, 'src');
      let script = textOf(element);
      if (type === 'text/babel' || type === 'text/jsx') {
        if (src) {
          const path = localPath(src, page, files);
          if (!path) throw new PreviewError(422, 'The JSX script could not be found in this repository.');
          script = (await read(path)).toString('utf8');
        }
        try {
          script = (await transform(script, { loader: 'jsx', jsx: 'transform', target: 'es2020' })).code;
        } catch {
          throw new PreviewError(422, 'The preview could not compile this repository’s JSX.');
        }
        put(element, 'type', 'text/javascript');
        bundled = true;
      } else if (type === 'module') {
        if (src) {
          const path = localPath(src, page, files);
          if (!path) throw new PreviewError(422, 'The entry module could not be found in this repository.');
          const relative = posix.relative(posix.dirname(page), path);
          script = 'import ' + JSON.stringify(relative.startsWith('.') ? relative : './' + relative);
        }
        const output = await compile(script, 'js');
        const parent = adapter.getParentNode(element);
        if (parent) stylesheet(parent, output.css, element);
        script = output.js;
        bundled = true;
      } else if (!type || ['text/javascript', 'application/javascript'].includes(type)) {
        if (src) {
          const path = localPath(src, page, files);
          if (path) script = (await read(path)).toString('utf8');
          else {
            const runtime = browserRuntime(src);
            if (!runtime) {
              adapter.detachNode(element);
              continue;
            }
            try { script = await runtime; } catch (problem) {
              throw new PreviewError(502, problem instanceof Error ? problem.message : 'Browser runtime unavailable.');
            }
          }
          if (attr(element, 'defer') !== undefined || attr(element, 'async') !== undefined) deferred.push(element);
        }
      } else {
        if (type !== 'application/json' && type !== 'application/ld+json') adapter.detachNode(element);
        else remove(element, 'src');
        continue;
      }
      remove(element, 'src', 'href', 'xlink:href', 'async', 'defer');
      replaceContent(element, safeClosingTag(script, 'script'));
      executable ||= Boolean(script.trim());
      continue;
    }
    if (tag === 'link') {
      const href = attr(element, 'href');
      const parent = adapter.getParentNode(element);
      const path = href && localPath(href, page, files);
      if (attr(element, 'rel')?.split(/\s+/).includes('stylesheet') && path && parent) {
        const relative = posix.relative(posix.dirname(page), path);
        const css = await compile('@import ' + JSON.stringify(relative.startsWith('.') ? relative : './' + relative) + ';', 'css');
        stylesheet(parent, css.css, element);
      }
      adapter.detachNode(element);
      continue;
    }
    if (tag === 'style') {
      const source = textOf(element);
      const css = /url\(|@import/i.test(source) ? (await compile(source, 'css')).css : source;
      replaceContent(element, safeClosingTag(css, 'style'));
      continue;
    }
    for (const name of ['src', 'poster']) {
      const value = attr(element, name);
      if (!value) continue;
      const safe = await assetUrl(value, page);
      if (safe) put(element, name, safe);
      else remove(element, name);
    }
    for (const name of ['href', 'action', 'formaction', 'xlink:href', 'background']) {
      const value = attr(element, name);
      if (value && !value.startsWith('#')) {
        const next = tag === 'a' && name === 'href' ? linkedPage(value) : null;
        if (next) {
          put(element, 'href', '#');
          put(element, 'data-preview-page', next);
          remove(element, 'target', 'download');
          internalNavigation = true;
        } else remove(element, name);
      }
    }
  }
  for (const element of deferred) {
    adapter.detachNode(element);
    adapter.appendChild(body, element);
  }
  // React starters may leave the entry script for their build tool to inject.
  if (page === 'public/index.html' && files.has('package.json') &&
      elements.some(element => attr(element, 'id') === 'root') &&
      !elements.some(element => element.tagName === 'script' &&
        (!attr(element, 'type') || /module|jsx|babel|javascript/i.test(attr(element, 'type') ?? '')))) {
    const entry = ['src/index.tsx', 'src/index.jsx', 'src/index.js'].find(path => files.has(path));
    if (entry) {
      const output = await compile('import ' + JSON.stringify('../' + entry), 'js');
      stylesheet(head, output.css);
      const mount = adapter.createElement('script', head.namespaceURI, [{ name: 'type', value: 'module' }]);
      replaceContent(mount, safeClosingTag(output.js, 'script'));
      adapter.appendChild(body, mount);
      bundled = true;
      executable = true;
    }
  }
  // A framework template (an empty mount point, or build placeholders) renders a blank
  // page until its own build tool has run. Say so, so the published site can be shown.
  if (!executable && files.has('package.json') && isBuildTemplate(source, elements)) {
    throw new PreviewError(422, 'This app needs its own build step before it can run.');
  }
  if (internalNavigation) {
    const hook = adapter.createElement('script', head.namespaceURI, []);
    replaceContent(hook, `document.addEventListener("click", event => {
      if (!event.isTrusted || !(event.target instanceof Element)) return;
      const link = event.target.closest("a[data-preview-page]");
      if (!link) return;
      event.preventDefault();
      window.parent.postMessage({ kind: "repo-preview-page", path: link.dataset.previewPage }, "*");
    }, true);`);
    adapter.appendChild(head, hook);
  }
  const hasPageContent = body.childNodes.some(node => adapter.isTextNode(node)
    ? Boolean(node.value.trim())
    : adapter.isElementNode(node) && !['script', 'style', 'noscript'].includes(node.tagName));
  if (!hasPageContent && !executable) throw new PreviewError(422, 'This entry page contains no app markup or executable script.');
  return { html: serialize(document), bundled };
}
