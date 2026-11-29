import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { AppWindow, BookOpen, Box, Boxes, Code2, ExternalLink, GitBranch, Github, Globe2, LayoutDashboard, LoaderCircle, Maximize2 } from 'lucide-react';
import { githubFileUrl, type CityData, type PageOutline, type RenderedPreview, type RepositoryReadme } from './model';
import { ProjectReview, type RepoReader } from './ProjectReview';

export const previewExample = 'gabrielecirulli/2048';

type Mode = 'review' | 'source' | 'local' | 'live' | 'readme' | 'unavailable' | 'generated';
const GeneratedPreview = lazy(() => import('./GeneratedPreview').then(module => ({ default: module.GeneratedPreview })));
type Result<T> = { key: string; data?: T; error?: string };

interface Props {
  city: CityData;
  busy: boolean;
  loadExample(): void;
  openCity(): void;
  request: RepoReader;
  full?: 'review' | 'source';
}

export function RepositoryPreview({ city, busy, loadExample, openCity, request, full }: Props) {
  const info = city.preview;
  const canPreview = Boolean(info?.pages.length);
  const website = info?.website;
  const localApp = info?.localApp && new URL(info.localApp).origin !== window.location.origin ? info.localApp : null;
  const firstPage = info?.pages[0];
  const canGenerate = Boolean(city.sha && (info?.assets?.models.length || info?.assets?.images.length));
  const [mode, setMode] = useState<Mode>(full === 'review' ? 'review' : localApp ? 'local' : canPreview ? 'source'
    : canGenerate ? 'generated' : website ? 'live' : 'unavailable');
  const [page, setPage] = useState(() => {
    const requested = full === 'source' ? new URLSearchParams(window.location.search).get('page') : null;
    return requested && /\.html?$/i.test(requested) ? requested : firstPage ?? '';
  });
  const [doc, setDoc] = useState<Result<RenderedPreview> | null>(null);
  const [retry, setRetry] = useState(0);
  const [readme, setReadme] = useState<Result<RepositoryReadme> | null>(null);
  const [outline, setOutline] = useState<PageOutline>();
  const [embedded, setEmbedded] = useState(!canPreview && Boolean(website));
  const [runtimeError, setRuntimeError] = useState('');
  const frame = useRef<HTMLIFrameElement>(null);
  const automatic = useRef(!full);
  const attempted = useRef(new Set<string>());

  function choosePage(path: string) {
    automatic.current = false;
    setRuntimeError('');
    setPage(path);
  }

  function tryAnotherPage() {
    if (!automatic.current || attempted.current.size >= 3) return false;
    const alternative = city.preview?.pages.find(candidate => !attempted.current.has(candidate));
    if (!alternative) return false;
    setRuntimeError('');
    setPage(alternative);
    return true;
  }

  useEffect(() => {
    if (mode !== 'source' || !canPreview || !page || !city.sha) return;
    const controller = new AbortController();
    attempted.current.add(page);
    void request<RenderedPreview>(city.fullName, controller.signal, { rev: city.sha, page })
      .then(data => { if (!controller.signal.aborted) setDoc({ key: page, data }); })
      .catch(problem => {
        if (controller.signal.aborted) return;
        const eligible = problem instanceof Error && 'status' in problem && [404, 422].includes(Number(problem.status));
        if (eligible && tryAnotherPage()) return;
        setDoc({ key: page, error: problem instanceof Error ? problem.message : 'Preview unavailable.' });
      });
    return () => controller.abort();
  }, [mode, canPreview, page, city, request, retry]);

  useEffect(() => {
    if ((mode !== 'review' && mode !== 'readme' && mode !== 'unavailable') || !info?.readme || !city.sha) return;
    const controller = new AbortController();
    void request<RepositoryReadme>(city.fullName, controller.signal, { rev: city.sha, readme: '1' })
      .then(data => { if (!controller.signal.aborted) setReadme({ key: city.sha, data }); })
      .catch(problem => {
        if (!controller.signal.aborted) setReadme({ key: city.sha, error: problem instanceof Error ? problem.message : 'README unavailable.' });
      });
    return () => controller.abort();
  }, [mode, info?.readme, city, request]);

  useEffect(() => {
    if (mode !== 'review' || !city.sha || !firstPage) return;
    const controller = new AbortController();
    void request<PageOutline>(city.fullName, controller.signal, { rev: city.sha, outline: firstPage })
      .then(value => { if (!controller.signal.aborted) setOutline(value); }).catch(() => {});
    return () => controller.abort();
  }, [mode, city, firstPage, request]);

  useEffect(() => {
    if (mode !== 'source') return;
    function navigate(event: MessageEvent) {
      if (event.source !== frame.current?.contentWindow || event.origin !== 'null') return;
      const path = event.data?.path;
      if (event.data?.kind === 'repo-preview-error' && typeof event.data.message === 'string') {
        setRuntimeError(event.data.message.slice(0, 280));
      }
      if (event.data?.kind === 'repo-preview-empty' && !tryAnotherPage()) {
        setRuntimeError('This page did not display an interface. It may need a separate build or runtime.');
      }
      if (event.data?.kind === 'repo-preview-page' && typeof path === 'string' && path.length <= 1000 && /\.html?$/i.test(path)) {
        choosePage(path);
      }
    }
    window.addEventListener('message', navigate);
    return () => window.removeEventListener('message', navigate);
  }, [mode, city]);

  if (busy) return <main className="preview-workspace quick-loading" aria-busy="true">
    <LoaderCircle className="spin" size={25} /><p>Reading repository…</p>
  </main>;

  if (!city.url) return <main className="preview-workspace welcome">
    <div className="welcome-card">
      <div className="preview-emblem" aria-hidden="true"><AppWindow size={32} strokeWidth={1.5} /></div>
      <h2>Run an app from GitHub</h2>
      <p>Paste a GitHub repo link to open its web app. Private repos use this computer’s GitHub login.</p>
      <div className="welcome-actions">
        <button type="button" className="button load-button" onClick={loadExample}><AppWindow size={17} /> Try the demo app</button>
        <button type="button" className="button" onClick={openCity}><Box size={17} /> Explore demo city</button>
      </div>
    </div>
  </main>;

  const currentDoc = doc?.key === page ? doc : null;
  const currentReadme = readme?.key === city.sha ? readme : null;
  const viewLink = new URL('/', window.location.origin);
  viewLink.searchParams.set('repo', city.fullName);
  viewLink.searchParams.set('rev', city.sha);
  const fullLink = new URL(viewLink);
  fullLink.searchParams.set('full', mode === 'source' ? 'source' : 'review');
  if (mode === 'source' && page) fullLink.searchParams.set('page', page);
  const previewPages = info?.pages.includes(page) ? info.pages : [...(info?.pages ?? []), page].filter(Boolean);

  return <main className={'preview-workspace repository-view' + (full ? ' repository-full' : '')}>
    <header className="repo-summary">
      <div>
        <div className="repo-title"><Github size={20} /><h2>{city.fullName}</h2></div>
        {info?.description && <p>{info.description}</p>}
      </div>
      <div className="repo-meta">
        {full && <a className="button" href={viewLink.href}>Back to repository</a>}
        <span><GitBranch size={15} />{city.branch}</span>
        {city.isPrivate && <span>Private</span>}
        {info?.stack.map(item => <span key={item}>{item}</span>)}
        <a className="button" href={city.url} target="_blank" rel="noreferrer">GitHub <ExternalLink size={14} /></a>
      </div>
    </header>

    <section className="preview-frame" aria-label="Repository preview">
      <div className="preview-toolbar">
        <nav className="preview-options" aria-label="Preview options">
          {canGenerate && <button type="button" aria-pressed={mode === 'generated'} onClick={() => setMode('generated')}><Boxes size={16} /> Generated preview</button>}
          {(localApp || canPreview || (!website && !canGenerate)) && <button type="button" aria-pressed={mode === 'local' || mode === 'source' || mode === 'unavailable'}
            onClick={() => setMode(localApp ? 'local' : canPreview ? 'source' : 'unavailable')}><AppWindow size={16} /> Running app</button>}
          {website && <button type="button" aria-pressed={mode === 'live'} onClick={() => setMode('live')}><Globe2 size={16} /> Live site</button>}
          <button type="button" aria-pressed={mode === 'review'} onClick={() => setMode('review')}><LayoutDashboard size={16} /> Project review</button>
          <button type="button" aria-pressed={mode === 'readme'} onClick={() => setMode('readme')}><BookOpen size={16} /> README &amp; files</button>
        </nav>
        <div className="preview-toolbar-actions">
          {mode === 'source' && <label className="entry-picker">
            <span>Page</span>
            <select value={page} onChange={event => choosePage(event.target.value)} aria-label="Preview page">
              {previewPages.map(path => <option value={path} key={path}>{path}</option>)}
            </select>
          </label>}
          {mode === 'live' && website && <a className="button" href={website.url} target="_blank" rel="noreferrer">Open live site <ExternalLink size={15} /></a>}
          {mode === 'local' && localApp && <a className="button" href={localApp} target="_blank" rel="noreferrer">
            <Maximize2 size={15} /> Open full app
          </a>}
          {!full && mode === 'source' && currentDoc?.data && <a className="button" href={fullLink.href} target="_blank" rel="noreferrer">
            <Maximize2 size={15} /> Open full preview
          </a>}
        </div>
      </div>

      {mode === 'review' && <ProjectReview city={city} outline={outline} readme={currentReadme?.data?.text ?? ''} request={request}
        onRun={localApp || canPreview ? () => setMode(localApp ? 'local' : 'source') : undefined} onReadme={() => setMode('readme')} />}

      {mode === 'local' && localApp && <iframe src={localApp} sandbox="allow-scripts allow-same-origin allow-forms"
        referrerPolicy="no-referrer" title="Running local repository app" />}

      {mode === 'generated' && <Suspense fallback={<div className="preview-message" role="status"><LoaderCircle className="spin" size={23} /><p>Preparing the generated preview…</p></div>}>
        <GeneratedPreview city={city} />
      </Suspense>}

      {mode === 'unavailable' && <>
        <div className="preview-unavailable" role="status">
          <AppWindow size={19} />
          <p><strong>No browser app was found.</strong> A running preview needs a browser entry page or published app URL. You can inspect the repository below.</p>
        </div>
        <ProjectReview city={city} readme={currentReadme?.data?.text ?? ''} request={request}
          onReadme={() => setMode('readme')} />
      </>}

      {mode === 'source' && (currentDoc?.data ?
        <>
          {runtimeError && <div className="preview-runtime-error" role="status">
            <p>The app reported an error in preview. {runtimeError}</p>
            <div className="preview-runtime-actions">
              {website && <a href={website.url} target="_blank" rel="noreferrer">Open live site</a>}
              <button type="button" className="link-button" onClick={() => setMode('review')}>Review source</button>
            </div>
          </div>}
          <iframe ref={frame} key={page} srcDoc={currentDoc.data.html} sandbox="allow-scripts" referrerPolicy="no-referrer" title="Running repository app preview" />
        </> :
        currentDoc?.error ? <div className="preview-message">
          <Code2 size={27} />
          <h3>Couldn’t run this page</h3>
          <p>{currentDoc.error}</p>
          <div className="welcome-actions">
            {website && <button type="button" className="button" onClick={() => setMode('live')}>View live site</button>}
            <button type="button" className="button" onClick={() => {
              setDoc(null);
              setRuntimeError('');
              setRetry(value => value + 1);
            }}>Retry preview</button>
            <button type="button" className="button" onClick={() => setMode('review')}>View project review</button>
            <button type="button" className="button" onClick={() => setMode('readme')}>View README &amp; files</button>
          </div>
        </div> : <div className="preview-message" role="status"><LoaderCircle className="spin" size={23} /><p>Preparing the page from GitHub files…</p></div>)}

      {mode === 'live' && website && (embedded ?
        <iframe src={website.url} sandbox="allow-scripts allow-forms" referrerPolicy="no-referrer" title="Published project site" /> :
        <div className="preview-message">
          <Globe2 size={29} />
          <h3>{website.label}</h3>
          <p>{new URL(website.url).hostname}</p>
          <div className="welcome-actions">
            <a className="button load-button" href={website.url} target="_blank" rel="noreferrer">Open in new tab <ExternalLink size={15} /></a>
            <button type="button" className="button" onClick={() => setEmbedded(true)}>Embed preview</button>
          </div>
        </div>)}

      {mode === 'readme' && <div className="readme-layout">
        <article className="readme">
          {info?.readme ? <>
            <header><h3>{info.readme.split('/').at(-1)}</h3>
              <a href={githubFileUrl(city, info.readme)} target="_blank" rel="noreferrer">Read on GitHub <ExternalLink size={13} /></a>
            </header>
            {currentReadme?.data ? <>
              <pre>{currentReadme.data.text}</pre>
              {currentReadme.data.partial && <p>Showing the first part of the README.</p>}
            </> : currentReadme?.error ? <p>{currentReadme.error}</p> : <p role="status">Loading README…</p>}
          </> : <p>This repository has no README in the returned tree.</p>}
        </article>
        <aside className="source-files">
          <h3>Source files</h3>
          {!canPreview && !website && <p>No browser entry or published site was found. Project setup is available in the source and README.</p>}
          {city.files.slice(0, 18).map(file => <a key={file.path} title={file.path} href={githubFileUrl(city, file.path)} target="_blank" rel="noreferrer">
            <Code2 size={15} /><span>{file.path}</span>
          </a>)}
          <button type="button" className="button" onClick={openCity}><Box size={16} /> Explore the 3D code map</button>
        </aside>
      </div>}
    </section>
  </main>;
}
