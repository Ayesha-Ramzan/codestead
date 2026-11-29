import { useEffect, useMemo, useRef, useState } from 'react';
import { AppWindow, BookOpen, Code2, ExternalLink, FileCode2, FolderOpen, Layers3, LoaderCircle, Search } from 'lucide-react';
import { fileKind, makeTour } from './explorer';
import { fileSize, githubFileUrl, type CityData, type PageOutline, type RepositoryReadme } from './model';

export type RepoReader = <T>(repo: string, signal: AbortSignal, query?: Record<string, string>) => Promise<T>;

function plain(markdown: string) {
  return markdown.replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]*>/g, '').replace(/[*_`~]/g, '').trim();
}

function documentSummary(text: string) {
  const lines = text.replace(/<!--[\s\S]*?-->/g, '').replace(/```[^\n]*\n[\s\S]*?(?:```|$)/g, '').split(/\r?\n/);
  const sections: { title: string; text: string }[] = [];
  let paragraph: string[] = [];
  let title = '';
  let name = '';
  let summary = '';
  function flush() {
    const value = paragraph.join(' ').trim();
    if (!title && !summary && value.length > 30) summary = value.slice(0, 460);
    if (title) sections.push({ title, text: value.slice(0, 400) });
    paragraph = [];
  }
  for (const raw of lines) {
    const heading = /^(#{1,4})\s+(.+?)\s*#*\s*$/.exec(raw.trim());
    if (heading) {
      flush();
      const headingText = plain(heading[2]);
      if (heading[1] === '#' && !name) name = headingText.slice(0, 130);
      else title = headingText.slice(0, 90);
    } else {
      const line = plain(raw.trim().replace(/^[-*>]\s+/, ''));
      if (line && !/^(?:https?:\/\/|[|])/i.test(line) && paragraph.join(' ').length < 460) paragraph.push(line);
    }
  }
  flush();
  return { name, summary, sections: sections.filter(section => section.title && section.text).slice(0, 7) };
}

const kinds = [
  { id: 'source', name: 'Source' },
  { id: 'tests', name: 'Tests' },
  { id: 'docs', name: 'Docs' },
  { id: 'other', name: 'Other' }
] as const;

export function ProjectReview({ city, readme, outline, request, onRun, onReadme }: {
  city: CityData;
  readme: string;
  outline?: PageOutline;
  request: RepoReader;
  onRun?: () => void;
  onReadme: () => void;
}) {
  const [open, setOpen] = useState<'overview' | 'files'>('overview');
  const [search, setSearch] = useState('');
  const entries = useMemo(() => makeTour(city.files), [city.files]);
  const documented = useMemo(() => documentSummary(readme), [readme]);
  const pages = city.preview?.pages ?? [];
  const [activeFile, setActiveFile] = useState(pages.find(page => city.files.some(file => file.path === page)) ?? entries[0]?.path ?? city.files[0]?.path ?? '');
  const [code, setCode] = useState<{ path: string; data?: RepositoryReadme; error?: string } | null>(null);
  const browser = useRef<HTMLDivElement>(null);
  const counts = useMemo(() => {
    const totals = { source: 0, tests: 0, docs: 0, other: 0 };
    for (const file of city.files) totals[fileKind(file.path)]++;
    return totals;
  }, [city.files]);

  useEffect(() => {
    if (open === 'files') browser.current?.scrollIntoView({ block: 'start' });
  }, [open]);

  useEffect(() => {
    if (!activeFile || open !== 'files') return;
    const controller = new AbortController();
    void request<RepositoryReadme>(city.fullName, controller.signal, { rev: city.sha, sourceFile: activeFile })
      .then(data => { if (!controller.signal.aborted) setCode({ path: activeFile, data }); })
      .catch(problem => {
        if (!controller.signal.aborted) setCode({ path: activeFile, error: problem instanceof Error ? problem.message : 'Source unavailable.' });
      });
    return () => controller.abort();
  }, [activeFile, city, open, request]);

  function showFile(path: string) {
    setSearch('');
    setActiveFile(path);
    setOpen('files');
  }

  const title = outline?.headings[0] || outline?.title || documented.name || city.name.replace(/[-_]+/g, ' ');
  const description = city.preview?.description || documented.summary || outline?.intro;
  const category = pages.length ? 'Website source' : city.preview?.stack.length ? 'Software project' : 'Repository';
  const filtered = city.files.filter(file => file.path.toLowerCase().includes(search.trim().toLowerCase()));
  const current = code?.path === activeFile ? code : null;
  const sourceFile = city.files.find(file => file.path === activeFile);

  return <div className="project-review">
    <div className="review-hero">
      <div className="review-hero-copy">
        <span className="review-category"><span />{category}</span>
        <h3>{title}</h3>
        {description && <p>{description}</p>}
        <div className="review-actions">
          {onRun && <button type="button" className="button load-button" onClick={onRun}><AppWindow size={17} /> Run website</button>}
          {city.files.length > 0 && <button type="button" className="button" onClick={() => setOpen('files')}><Code2 size={17} /> Browse code</button>}
          {city.preview?.readme && <button type="button" className="button" onClick={onReadme}><BookOpen size={16} /> README</button>}
        </div>
      </div>
      <div className="review-details">
        <div className="review-details-title"><Layers3 size={18} /><h4>Repository contents</h4></div>
        <div className="review-stats">
          <div><strong>{city.totalFiles.toLocaleString()}{city.partial ? '+' : ''}</strong><span>Mapped files</span></div>
          {pages.length > 0 && <div><strong>{pages.length}</strong><span>Preview pages</span></div>}
          <div><strong>{counts.source.toLocaleString()}</strong><span>Source in view</span></div>
        </div>
        {city.preview?.stack.length ? <div className="review-tags">{city.preview.stack.map(item => <span key={item}>{item}</span>)}</div>
          : <div className="review-tags">{kinds.filter(kind => counts[kind.id]).map(kind => <span key={kind.id}>{kind.name} · {counts[kind.id]}</span>)}</div>}
      </div>
    </div>

    <div className="review-switch" role="group" aria-label="Project review sections">
      <button type="button" aria-pressed={open === 'overview'} onClick={() => setOpen('overview')}>Overview</button>
      <button type="button" aria-pressed={open === 'files'} onClick={() => setOpen('files')}><FolderOpen size={15} /> Files</button>
    </div>

    {open === 'overview' && <div className="review-grid">
      {(outline?.headings.length || documented.sections.length) ? <section className="review-card">
        <h4><BookOpen size={17} />{outline?.headings.length ? 'On the website' : 'In the README'}</h4>
        {outline?.headings.length ? <ul className="review-outline">{outline.headings.map(heading => <li key={heading}>{heading}</li>)}</ul>
          : documented.sections.map((section, index) => <details key={section.title + index}>
            <summary>{section.title}</summary>
            <p>{section.text}</p>
          </details>)}
      </section> : null}
      <section className="review-card">
        <h4><FileCode2 size={17} />Start exploring</h4>
        {(entries.length ? entries.map(item => ({ title: item.title, path: item.path })) :
          city.files.slice(0, 5).map(file => ({ title: file.path.split('/').at(-1), path: file.path }))).map(item =>
          <button type="button" className="review-path" key={item.path} onClick={() => showFile(item.path)}>
            <Code2 size={16} /><span><strong>{item.title}</strong><code>{item.path}</code></span>
          </button>)}
        {!city.files.length && <p>There are no text source files in the returned tree.</p>}
      </section>
    </div>}

    {open === 'files' && <div ref={browser} className="review-browser">
      <div className="review-file-nav">
        <label className="review-file-search"><Search size={16} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Find a file" aria-label="Find a repository file" /></label>
        <div className="review-file-results">
          {filtered.slice(0, 100).map(file => <button type="button" key={file.path} title={file.path} aria-pressed={activeFile === file.path}
            onClick={() => setActiveFile(file.path)}><Code2 size={14} /><span>{file.path}</span></button>)}
          {!filtered.length && <p>No files match.</p>}
          {filtered.length > 100 && <p>Search to see more files.</p>}
        </div>
      </div>
      <div className="review-source">
        {sourceFile && <header><div><strong>{sourceFile.path}</strong><span>{fileSize(sourceFile.size)}</span></div>
          <a href={githubFileUrl(city, sourceFile.path)} target="_blank" rel="noreferrer">On GitHub <ExternalLink size={13} /></a></header>}
        {current?.data ? <>
          <pre>{current.data.text || 'This file is empty.'}</pre>
          {current.data.partial && <p>Showing the beginning of this file.</p>}
        </> : activeFile ? <p role="status">{current?.error ?? <><LoaderCircle className="spin" size={15} /> Reading file…</>}</p> : <p>Choose a file to read it here.</p>}
      </div>
    </div>}
  </div>;
}
