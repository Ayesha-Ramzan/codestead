import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Activity as ActivityIcon, AppWindow, Bot, Box, Camera, CircleHelp, Code2, MessageCircleQuestion, ExternalLink, FileCode2, Folder, GitBranch, Languages,
  GitCommitHorizontal, Github, GitFork, Layers3, Link2, LoaderCircle, LocateFixed, Map, Minus, Plus, RotateCcw, Search, Sparkles, X
} from 'lucide-react';
import type { BuildEvent, BuildNote, BuildPlan, CityControls, CityScheme } from './CityScene';
import { baseLang, isLanguage, languages, useTranslator } from './i18n';
import { useSources } from './useSources';
import { historyStages } from './history';
import { videoType } from './recorder';
import { aiLanguage, useAi } from './ai';
import { AiSettingsDialog, AskPanel } from './AiUi';
import { BadgeDialog } from './BadgeDialog';
import { CodeView, InsidePanel } from './CodeViewer';
import { brand, buildStages, describeFile, leadFile } from './analyze';
import { BuildBar, PosterModal, schemes, type BuildState } from './BuildUi';
import { SummaryView } from './SummaryView';
import { CommitTimeline, FileFilters, ImportsPanel, RepoTour } from './ExplorerPanels';
import { previewExample, RepositoryPreview } from './RepositoryPreview';
import { fileKind, isDependencySource, makeTour, readSharedView, repoFromPath, shareUrl, type FileFilter } from './explorer';
import { demo, demoActivity, demoImports, palette } from './layout';
import { COMMIT_WINDOW, districtOf, fileSize, githubFileUrl, repoFromInput, type Activity, type CameraView, type CityData, type Dependencies, type History } from './model';
import './style.css';
import './theme.css';

const emptyCounts: Record<string, number> = {};
const emptyImports: string[] = [];
const example = 'sindresorhus/slugify';
const CityScene = lazy(() => import('./CityScene').then(module => ({ default: module.CityScene })));

class RepoRequestError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

function CityMark() {
  return <div className="city-mark" aria-hidden="true"><Box size={21} strokeWidth={1.75} /></div>;
}

async function requestRepo<T>(repo: string, signal: AbortSignal, query: Record<string, string> = {}): Promise<T> {
  const parameters = new URLSearchParams({ repo, ...query });
  const response = await fetch('/api/repo?' + parameters, { signal });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new RepoRequestError(response.status, result?.error || 'Could not load the repository. Try again.');
  return result as T;
}

function App() {
  const [view, setView] = useState<'preview' | 'summary' | 'city' | 'code'>(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('view') === 'summary') return 'summary';
    if (params.get('view') === 'code') return 'code';
    if (!params.has('view') && !params.has('repo') && repoFromPath(window.location.pathname)) return 'city';
    return params.get('view') === 'city' || params.has('camera') || params.has('file') ? 'city' : 'preview';
  });
  const [langCode, setLangCode] = useState(() => {
    try {
      const saved = localStorage.getItem('codestead-lang');
      return isLanguage(saved) ? saved : saved === 'ur' ? 'roman-ur' : 'en';
    } catch { return 'en'; }
  });
  const lang = baseLang(langCode);
  const { tr, translateNow, status: translatorStatus, progress: translatorProgress, retry: retryTranslator } = useTranslator(langCode);
  const [scheme, setScheme] = useState<CityScheme>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('codestead-colours') ?? 'null') as CityScheme | null;
      if (saved && typeof saved.rising === 'string' && (saved.districts === null || Array.isArray(saved.districts))) return saved;
    } catch { /* Use the default colours. */ }
    return { districts: schemes[0].districts, rising: schemes[0].rising };
  });
  const [zoomPath, setZoomPath] = useState<string | null>(null);
  const [codePath, setCodePath] = useState<string | null>(null);
  const [replay, setReplay] = useState(0);
  const [posterOpen, setPosterOpen] = useState(false);
  const [build, setBuild] = useState<BuildState>({ stage: 0, playing: true, done: false, speed: 1 });
  const [input, setInput] = useState('');
  const [city, setCity] = useState(demo);
  const [loadGeneration, setLoadGeneration] = useState(0);
  const [activity, setActivity] = useState<Activity | null>(demoActivity);
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');
  const [authHelp, setAuthHelp] = useState(false);
  const [activityError, setActivityError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [selection, setSelection] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ path: string; key: number } | null>(null);
  const [help, setHelp] = useState(false);
  const [activityEnabled, setActivityEnabled] = useState(true);
  const [saving, setSaving] = useState(false);
  const [cameraView, setCameraView] = useState<CameraView | null>(null);
  const [manualLink, setManualLink] = useState('');
  const [filter, setFilter] = useState<FileFilter>('all');
  const [explorer, setExplorer] = useState<'tour' | 'timeline' | null>(null);
  const [stopIndex, setStopIndex] = useState(0);
  const [commitIndex, setCommitIndex] = useState<number | null>(null);
  const [importsEnabled, setImportsEnabled] = useState(false);
  const [importResult, setImportResult] = useState<{ key: string; data: Dependencies | null; error: string } | null>(null);
  const request = useRef<AbortController | null>(null);
  const sources = useSources(city, requestRepo);
  const ai = useAi();
  const [aiOpen, setAiOpen] = useState(false);
  const [badgeOpen, setBadgeOpen] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const [aiSummaryText, setAiSummaryText] = useState('');
  const [aiNotes, setAiNotes] = useState<{ key: string; notes: Record<string, string> }>({ key: '', notes: {} });
  const notesKey = city.fullName + '@' + city.sha + '@' + langCode + '@' + (ai.state.label ?? '') + (ai.state.model ?? '');
  const notes = aiNotes.key === notesKey ? aiNotes.notes : null;
  const loadSource = sources.load;
  const controls = useRef<CityControls>(null);
  const focusKey = useRef(0);
  const searchInput = useRef<HTMLInputElement>(null);

  const districts = useMemo(() => new Set(city.files.map(file => districtOf(file.path))).size, [city.files]);
  const current = useMemo(() => city.files.find(file => file.path === selection), [city.files, selection]);
  const results = useMemo(() => {
    const query = search.toLowerCase().trim();
    if (!query) return [];
    return city.files.filter(file => file.path.toLowerCase().includes(query));
  }, [city.files, search]);
  const hotCount = useMemo(() => Object.values(activity?.counts ?? {}).filter(value => value >= 3).length, [activity]);
  const touched = current && activity && Object.hasOwn(activity.counts, current.path) ? activity.counts[current.path] : 0;
  const matchingFiles = useMemo(() => filter === 'all' ? null :
    new Set(city.files.filter(file => fileKind(file.path) === filter).map(file => file.path)), [city.files, filter]);
  const tour = useMemo(() => makeTour(city.files), [city.files]);
  const reduceMotion = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches, []);
  const layerStages = useMemo(() => buildStages(city.files), [city.files]);
  const [buildMode, setBuildMode] = useState<'layers' | 'history'>('layers');
  const [history, setHistory] = useState<{ key: string; data?: History; error?: string } | null>(null);
  const historyKey = city.fullName + '@' + city.sha;
  const currentHistory = history?.key === historyKey ? history : null;
  const timeStages = useMemo(() => currentHistory?.data ? historyStages(currentHistory.data, city.files) : [], [currentHistory?.data, city.files]);
  const usingHistory = buildMode === 'history' && timeStages.length > 0;
  const stages = usingHistory ? timeStages : layerStages;

  // The history is read only when asked for: it costs a few GitHub requests per sample.
  useEffect(() => {
    if (buildMode !== 'history' || !city.sha || currentHistory?.data) return;
    const controller = new AbortController();
    setHistory({ key: historyKey });
    void requestRepo<History>(city.fullName, controller.signal, { rev: city.sha, history: '1' })
      .then(data => { if (!controller.signal.aborted) setHistory({ key: historyKey, data }); })
      .catch(problem => {
        if (!controller.signal.aborted) setHistory({ key: historyKey, error: problem instanceof Error ? problem.message : 'History unavailable.' });
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buildMode, historyKey]);
  const plan = useMemo<BuildPlan | null>(() => reduceMotion || !stages.length ? null : {
    stages: stages.map(stage => ({ paths: stage.paths, lead: leadFile(stage, city.files) }))
  }, [stages, city.files, reduceMotion, replay]);
  const note = useMemo<BuildNote | null>(() => {
    const stage = plan && !build.done ? stages[build.stage] : null;
    if (!stage) return null;
    const lead = leadFile(stage, city.files);
    return {
      path: lead, title: tr(stage.title[lang]), color: stage.color, body: tr(stage.blurb[lang]),
      detail: notes?.[lead] ?? tr(describeFile(lead, lang)), step: tr(lang === 'en' ? 'Step' : 'Marhala') + ' ' + (build.stage + 1) + '/' + stages.length
    };
  }, [plan, stages, build.stage, build.done, city.files, lang, tr, notes]);
  const describe = useCallback((path: string) => ({ title: path.split('/').at(-1) ?? path, body: notes?.[path] ?? tr(describeFile(path, lang)) }), [lang, tr, notes]);

  // AI sticky notes: one short line per important file, written in the chosen language.
  useEffect(() => {
    if (!ai.ready || !city.sha || view !== 'city' || aiNotes.key === notesKey) return;
    let cancelled = false;
    const owner = notesKey;
    const important = [...city.files].filter(file => file.size > 0 && file.size < 200_000 && fileKind(file.path) !== 'other')
      .sort((a, b) => b.size - a.size).slice(0, 80).map(file => file.path);
    const leads = stages.map(stage => leadFile(stage, city.files));
    const paths = [...new Set([...leads, ...important])].slice(0, 80);
    setAiNotes({ key: owner, notes: {} });
    void (async () => {
      for (let start = 0; start < paths.length && !cancelled; start += 40) {
        const batch = await Promise.all(paths.slice(start, start + 40).map(async path => ({ path, text: (await sources.read(path)).text ?? '' })));
        try {
          const { result } = await ai.run<{ notes?: Record<string, unknown> }>('notes', {
            repo: city.fullName, language: aiLanguage(langCode), files: batch.filter(item => item.text)
          });
          const clean = Object.fromEntries(Object.entries(result.notes ?? {}).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && paths.includes(entry[0])));
          if (!cancelled) setAiNotes(previous => previous.key === owner ? { key: owner, notes: { ...previous.notes, ...clean } } : previous);
        } catch {
          break; // Built-in descriptions stay in place when the AI is unavailable.
        }
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ai.ready, notesKey, view]);
  const onHover = useCallback((path: string | null) => {
    if (path) loadSource(path);
  }, [loadSource]);
  const onZoom = useCallback((path: string | null) => {
    setZoomPath(path);
    if (path) loadSource(path);
  }, [loadSource]);
  const peek = useCallback((path: string) => sources.entries[path]?.text, [sources.entries]);
  const facadeText = zoomPath ? sources.entries[zoomPath]?.text : undefined;
  const facade = useMemo(() => zoomPath && facadeText !== undefined ? { path: zoomPath, text: facadeText } : null, [zoomPath, facadeText]);
  const onBuild = useCallback((event: BuildEvent) => {
    setBuild(previous => event.type === 'done' ? { ...previous, done: true, playing: false }
      : { ...previous, stage: event.index, done: false, playing: true });
  }, []);
  const capture = useCallback((width: number, height: number) => controls.current?.capture(width, height) ?? null, []);

  useEffect(() => {
    setBuild(previous => ({ stage: 0, playing: true, done: !plan, speed: previous.speed }));
    setPosterOpen(false);
  }, [plan]);

  function chooseLang(next: string) {
    setLangCode(next);
    try { localStorage.setItem('codestead-lang', next); } catch { /* The choice still applies to this visit. */ }
  }
  function chooseScheme(next: CityScheme) {
    setScheme(next);
    try { localStorage.setItem('codestead-colours', JSON.stringify(next)); } catch { /* The colours still apply to this visit. */ }
  }
  function openCode(path: string | null) {
    setCodePath(path);
    setView('code');
  }
  useEffect(() => { if (selection) loadSource(selection); }, [selection, loadSource]);
  // Video export: record the whole build from the first step, then download the file.
  const [recording, setRecording] = useState(false);
  const stopRecording = useRef<(() => Promise<Blob>) | null>(null);
  const videoName = useRef('city');

  async function finishVideo() {
    const stop = stopRecording.current;
    if (!stop) return;
    stopRecording.current = null;
    setRecording(false);
    const blob = await stop();
    if (!blob.size) { setNotice('The browser returned an empty video.'); return; }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = videoName.current + '-build.' + (blob.type.includes('mp4') ? 'mp4' : 'webm');
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setNotice('Video saved.');
  }
  function toggleVideo() {
    if (stopRecording.current) { void finishVideo(); return; }
    const stop = controls.current?.record({ title: city.fullName, brand: brand.name + ' · ' + brand.tagline.en });
    if (!stop) { setNotice('This browser cannot record video.'); return; }
    stopRecording.current = stop;
    videoName.current = city.name;
    setRecording(true);
    setReplay(value => value + 1);
  }
  // Keep a short tail on the finished city, then save.
  useEffect(() => {
    if (!recording || !build.done) return;
    const timer = window.setTimeout(() => void finishVideo(), 3000);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recording, build.done]);
  // Leaving the city or loading another repository cancels the recording.
  useEffect(() => () => {
    void stopRecording.current?.();
    stopRecording.current = null;
    setRecording(false);
  }, [view, city]);

  function toggleBuild() {
    controls.current?.buildPause(build.playing);
    setBuild({ ...build, playing: !build.playing });
  }
  function seekBuild(index: number) {
    controls.current?.buildPause(false);
    controls.current?.buildSeek(index);
    setBuild(previous => ({ ...previous, stage: index, playing: true, done: false }));
  }
  function cycleSpeed() {
    const next = build.speed === 1 ? 1.5 : build.speed === 1.5 ? 2 : build.speed === 2 ? .5 : 1;
    controls.current?.buildSpeed(next);
    setBuild({ ...build, speed: next });
  }
  const timeline = useMemo(() => activity ? [...activity.commits].reverse() : [], [activity]);
  const timelineIndex = commitIndex ?? Math.max(timeline.length - 1, 0);
  const commitPaths = useMemo(() => {
    const paths = explorer === 'timeline' ? timeline[timelineIndex]?.paths : null;
    return paths ? new Set(paths) : null;
  }, [explorer, timeline, timelineIndex]);
  const layers = useMemo(() => ({
    counts: activityEnabled ? activity?.counts ?? emptyCounts : emptyCounts,
    matches: matchingFiles,
    commitPaths
  }), [activity, activityEnabled, matchingFiles, commitPaths]);
  const importPath = current && importsEnabled && isDependencySource(current.path) ? current.path : null;
  const importKey = importPath ? city.sha + ':' + importPath : null;
  const activeImports = importResult?.key === importKey ? importResult : null;

  useEffect(() => {
    const { repo, revision, path, camera } = readSharedView(new URL(window.location.href));
    if (repo) void load(repo, { revision, path, camera });
    else {
      if (path && demo.files.some(file => file.path === path)) setSelection(path);
      if (camera) setCameraView(camera);
    }
    return () => request.current?.abort();
  }, []);

  useEffect(() => {
    if (city === demo || view !== 'city' || !city.files.length) return;
    const controller = new AbortController();
    setScanning(true);
    setActivityError('');
    void requestRepo<Activity>(city.fullName, controller.signal, { rev: city.sha, activity: city.sha })
      .then(data => { if (!controller.signal.aborted) setActivity(data); })
      .catch(problem => {
        if (!controller.signal.aborted) setActivityError(problem instanceof Error ? problem.message : 'Activity unavailable.');
      })
      .finally(() => { if (!controller.signal.aborted) setScanning(false); });
    return () => controller.abort();
  }, [city, view]);

  useEffect(() => {
    if (!importKey || !importPath) return;
    if (city === demo) {
      setImportResult({ key: importKey, data: { paths: demoImports[importPath] ?? [], unresolved: 0 }, error: '' });
      return;
    }
    const controller = new AbortController();
    setImportResult(null);
    void requestRepo<Dependencies>(city.fullName, controller.signal, { rev: city.sha, imports: importPath })
      .then(data => {
        if (!controller.signal.aborted) setImportResult({ key: importKey, data, error: '' });
      })
      .catch(problem => {
        if (!controller.signal.aborted) {
          setImportResult({ key: importKey, data: null, error: problem instanceof Error ? problem.message : 'Imports unavailable.' });
        }
      });
    return () => controller.abort();
  }, [city, importKey, importPath]);
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setHelp(false);
        setSelection(null);
        setSearch('');
      }
      if (event.key === '/' && !(event.target instanceof HTMLInputElement) && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        searchInput.current?.focus();
      }
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);

  function resetExplorer() {
    setExplorer(null);
    setStopIndex(0);
    setCommitIndex(null);
    setFilter('all');
    setImportsEnabled(false);
    setImportResult(null);
    setManualLink('');
  }

  async function load(value: string, shared?: { revision: string | null; path: string | null; camera: CameraView | null }) {
    const repo = repoFromInput(value);
    if (!repo) {
      setError('Enter a GitHub repository URL or owner/repo.');
      return;
    }
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setInput(value);
    setBusy(true);
    setScanning(false);
    setError('');
    setAuthHelp(false);
    setActivityError('');
    setNotice('');
    try {
      const key = repo.owner + '/' + repo.repo;
      const map = await requestRepo<CityData>(key, controller.signal, shared?.revision ? { rev: shared.revision } : {});
      if (controller.signal.aborted) return;
      setCity(map);
      setLoadGeneration(generation => generation + 1);
      setActivity(null);
      const sharedPath = shared?.path;
      setSelection(sharedPath && map.files.some(file => file.path === sharedPath) ? sharedPath : null);
      setFocus(null);
      setCameraView(shared?.camera ?? null);
      setSearch('');
      resetExplorer();
      if (!shared) clearSharedLocation();
    } catch (problem) {
      if (!controller.signal.aborted) {
        setError(problem instanceof Error ? problem.message : 'Could not load the repository.');
        setAuthHelp(problem instanceof RepoRequestError && [401, 403, 404].includes(problem.status));
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function showDemo() {
    request.current?.abort();
    setInput('');
    setCity(demo);
    setActivity(demoActivity);
    setSelection(null);
    setFocus(null);
    setCameraView(null);
    setSearch('');
    setError('');
    setActivityError('');
    setNotice('');
    setBusy(false);
    setScanning(false);
    resetExplorer();
    clearSharedLocation();
    controls.current?.reset();
  }

  function clearSharedLocation() {
    const url = new URL(window.location.href);
    for (const key of ['repo', 'rev', 'file', 'camera', 'view']) url.searchParams.delete(key);
    url.pathname = '/';
    if (url.href !== window.location.href) window.history.replaceState(null, '', url);
  }

  function jump(path: string) {
    setSelection(path);
    setFocus({ path, key: ++focusKey.current });
    setSearch('');
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void load(input);
  }

  function stepTour(index: number) {
    const stop = tour[index];
    if (!stop) return;
    setStopIndex(index);
    jump(stop.path);
  }

  async function copyLink() {
    const url = new URL(shareUrl(window.location.href, city, view === 'city' ? selection : null, controls.current?.view() ?? null));
    if (view === 'preview') url.searchParams.delete('view');
    else url.searchParams.set('view', view);
    setManualLink('');
    try {
      await navigator.clipboard.writeText(url.href);
      setNotice(view === 'city' ? 'City link copied.' : 'Repo link copied.');
    } catch {
      setManualLink(url.href);
    }
  }

  async function download() {
    if (!controls.current) return;
    setSaving(true);
    setNotice('');
    try {
      const blob = await controls.current.snapshot(city.fullName);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = city.name + '-city.png';
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setNotice('PNG downloaded.');
    } catch (problem) {
      setNotice(problem instanceof Error ? problem.message : 'Could not download PNG.');
    } finally {
      setSaving(false);
    }
  }

  const fullPreview = new URLSearchParams(window.location.search).get('full');
  if (view === 'preview' && city.url && (fullPreview === 'review' || fullPreview === 'source')) {
    return <RepositoryPreview key={loadGeneration} city={city} busy={busy} request={requestRepo}
      full={fullPreview} openCity={() => setView('city')} loadExample={() => void load(previewExample)} />;
  }

  return (
    <div className="app">
      <header className="masthead">
        <div className="brand"><CityMark /><div><h1>{brand.name.slice(0, 4)}<b>{brand.name.slice(4)}</b></h1><span>{tr(brand.tagline[lang])}</span></div></div>
        <nav className="workspace-tabs" aria-label="Repository views">
          <button type="button" className="button" aria-pressed={view === 'preview'} onClick={() => setView('preview')}><AppWindow size={16} /> {tr('App preview')}</button>
          <button type="button" className="button" aria-pressed={view === 'summary'} onClick={() => setView('summary')}><Sparkles size={16} /> {tr('Summary')}</button>
          <button type="button" className="button" aria-pressed={view === 'city'} onClick={() => setView('city')}><Box size={16} /> {tr('City build')}</button>
          <button type="button" className="button" aria-pressed={view === 'code'} onClick={() => openCode(selection)}><Code2 size={16} /> {tr('Code')}</button>
        </nav>
        <div className="mast-actions">
          <button type="button" className={'button ai-button' + (ai.ready ? ' is-on' : '')} onClick={() => setAiOpen(true)}
            aria-label={ai.ready ? 'AI settings (connected)' : 'AI settings'} title={ai.ready ? (ai.state.label ?? 'AI') + (ai.state.model ? ' · ' + ai.state.model : '') : 'Add an AI key'}>
            <Bot size={17} /><span>AI</span><i aria-hidden="true" />
          </button>
          <label className="lang-picker" title="Language">
            <Languages size={16} aria-hidden="true" />
            <select value={langCode} onChange={event => chooseLang(event.target.value)} aria-label="Language">
              {languages.map(item => <option key={item.code} value={item.code}>{item.label}</option>)}
            </select>
          </label>
          {view === 'city' && <button type="button" className="icon-button help-button" onClick={() => setHelp(!help)}
            aria-label="Map controls help" aria-expanded={help} aria-controls="map-help" title="Map controls help"><CircleHelp size={19} /></button>}
          <button type="button" className="button copy-button" disabled={busy || (view !== 'city' && !city.url)} onClick={() => void copyLink()} aria-label="Copy link" title="Copy link">
            <Link2 size={17} /> <span>{view !== 'city' && notice === 'Repo link copied.' ? 'Copied' : 'Copy link'}</span>
          </button>
          {view === 'city' && <button type="button" className="button screenshot-button" disabled={saving || !city.files.length} onClick={() => void download()}>
            {saving ? <LoaderCircle size={17} className="spin" /> : <Camera size={17} />} <span>Download PNG</span>
          </button>}
        </div>
      </header>
      <div className="repo-bar">
        <form className="repo-form" onSubmit={submit}>
          <div className="repo-field"><Github size={19} aria-hidden="true" /><input type="text" aria-label="Public GitHub repository URL"
            value={input} onChange={event => { setInput(event.target.value); setError(''); }}
            placeholder="Paste a GitHub repo URL" autoComplete="off" spellCheck={false} maxLength={260} /></div>
          <button className="button load-button" type="submit" disabled={busy}>
            {busy ? <LoaderCircle size={17} className="spin" /> : view === 'preview' ? <AppWindow size={17} /> : view === 'summary' ? <Sparkles size={17} /> : <Layers3 size={17} />}
            {busy ? tr('Loading…') : tr(view === 'preview' ? 'Open app preview' : view === 'summary' ? 'Summarize repo' : view === 'code' ? 'Open code' : 'Build city')}
          </button>
        </form>
        <div className="repo-links">
          <button type="button" className="link-button" onClick={() => void load(view === 'city' ? example : previewExample)} disabled={busy}>
            {view === 'city' ? 'Try a public repo' : 'Try the demo app'}
          </button>
          {city.url && !city.isPrivate && <button type="button" className="link-button" onClick={() => setBadgeOpen(true)}>{tr('Get README badge')}</button>}
          {city !== demo && <button type="button" className="link-button" onClick={showDemo}>{view !== 'city' ? 'Clear repo' : 'Back to demo'}</button>}
        </div>
      </div>
      {translatorStatus !== 'ready' && <div className="translate-note" role="status">
        {translatorStatus === 'loading' ? <><LoaderCircle className="spin" size={15} /> Preparing {languages.find(item => item.code === langCode)?.label} with your browser’s built-in translator{translatorProgress > 0 && translatorProgress < 1 ? ' · ' + Math.round(translatorProgress * 100) + '%' : ''}…</>
          : translatorStatus === 'needs-click' ? <>Your browser needs permission to download this language. <button type="button" className="link-button" onClick={retryTranslator}>Download language</button></>
          : <>This browser can’t translate to {languages.find(item => item.code === langCode)?.label} on-device, so English is shown. Use a recent Chrome on desktop, or pick English / Roman Urdu.</>}
      </div>}
      {error && <div className="load-error" role="alert"><span>{error}{authHelp && <>
        {' '}Use <code>gh auth login --hostname github.com</code> to connect GitHub on this computer, then retry.
      </>}</span><button className="icon-button" aria-label="Dismiss error" onClick={() => setError('')}><X size={16} /></button></div>}
      {manualLink && <div className="manual-link"><label htmlFor="city-link">{view !== 'city' ? 'Repo link' : 'City link'}</label>
        <input id="city-link" value={manualLink} readOnly onFocus={event => event.currentTarget.select()} autoFocus />
        <button type="button" className="icon-button" aria-label="Dismiss link" onClick={() => setManualLink('')}><X size={16} /></button>
      </div>}

      {view === 'summary' ? <SummaryView key={city === demo ? 'demo' : loadGeneration} city={city} lang={lang} code={langCode} tr={tr} request={requestRepo}
          ai={ai} onAiSettings={() => setAiOpen(true)} onAiText={setAiSummaryText} />
        : view === 'code' ? <CodeView key={city === demo ? 'demo' : loadGeneration} city={city} entries={sources.entries} load={loadSource}
          demo={!sources.available} lang={lang} tr={tr} initial={codePath} onShowInCity={path => { setView('city'); jump(path); }} />
        : view === 'preview' ? <RepositoryPreview key={city === demo ? 'demo' : loadGeneration} city={city} busy={busy} request={requestRepo}
        loadExample={() => void load(previewExample)} openCity={() => setView('city')} />
        : !city.files.length ? <main className="preview-workspace quick-loading">
          <Box size={28} /><p>No eligible files in this repository’s 3D map.</p>
          <button type="button" className="button" onClick={() => setView('preview')}>App preview</button>
        </main> : <main className={'workspace' + (build.done ? '' : ' is-building')}>
        <Suspense fallback={<div className="canvas-host quick-loading" role="status"><LoaderCircle size={22} className="spin" />Loading 3D map…</div>}>
          <CityScene ref={controls} files={city.files} layers={layers} activity={activity}
            active={selection} focus={focus} cameraView={cameraView} imports={activeImports?.data?.paths ?? emptyImports}
            note={note} plan={plan} scheme={scheme} describe={describe} onBuild={onBuild} onZoom={onZoom}
            onHover={sources.available ? onHover : undefined} peek={sources.available ? peek : undefined} facade={facade} onSelect={setSelection} />
        </Suspense>
        <div className="vignette" aria-hidden="true" />
        <aside className="map-sidebar" aria-label="Repository information">
          <section className="panel overview">
            <div className="panel-caption"><span className="signal" />{city === demo ? 'Demo repository' : 'Public repository'}</div>
            <h2 title={city.fullName}>{city.fullName}</h2>
            <div className="branch"><GitBranch size={14} /> <span>{city.branch}</span>
              {city.partial && <span className="partial-tag">Partial view</span>}
            </div>
            <div className="metrics">
              <div><strong>{city.files.length.toLocaleString()}</strong><span>Files</span></div>
              <div><strong>{districts.toLocaleString()}</strong><span>Districts</span></div>
              <div><strong>{activity ? hotCount.toLocaleString() : '—'}</strong><span>Hotspots</span></div>
            </div>
            {city.partial && <p className="muted compact">Showing {city.files.length.toLocaleString()} of at least {city.totalFiles.toLocaleString()} eligible files.</p>}
            <div className="search-field"><Search size={16} /><input ref={searchInput} placeholder="Find a file…" aria-label="Find a file" value={search}
              onChange={event => setSearch(event.target.value)}
              onKeyDown={event => { if (event.key === 'Enter' && results.length) jump(results[0].path); }} />
              {search ? <button type="button" className="icon-button clear-search" title="Clear search" aria-label="Clear search" onClick={() => setSearch('')}><X size={14} /></button> : <kbd>/</kbd>}
            </div>
            {search.trim() && <div className="search-results" aria-label="File search results">
              {results.slice(0, 8).map(file => <button type="button" key={file.path} onClick={() => jump(file.path)} title={file.path}>
                <FileCode2 size={15} /><span>{file.path}</span>
              </button>)}
              {!results.length && <p>No matching files.</p>}
              {results.length > 8 && <p>Showing 8 of {results.length.toLocaleString()} matches.</p>}
            </div>}
          </section>

          <section className="panel explore-actions" aria-label="Explore tools">
            <button type="button" className="button" aria-expanded={explorer === 'tour'} onClick={() => {
              if (explorer === 'tour') setExplorer(null);
              else { setExplorer('tour'); stepTour(0); }
            }}><Map size={16} /> Repo tour</button>
            <button type="button" className="button" aria-expanded={explorer === 'timeline'} onClick={() =>
              setExplorer(explorer === 'timeline' ? null : 'timeline')}><GitCommitHorizontal size={16} /> Timeline</button>
          </section>
          {explorer === 'tour' && <RepoTour stops={tour} index={stopIndex} onStep={stepTour} onClose={() => setExplorer(null)} />}

          <section className="panel legend">
            <div className="legend-head"><h3>Map layers</h3><Layers3 size={16} /></div>
            <div><span className="legend-icon district-icon">{palette.slice(0, 3).map(color => <i key={color} style={{ background: color }} />)}</span><span>Folder districts</span></div>
            <div><span className="legend-icon"><Box size={15} /></span><span>Building height = file size</span></div>
            <label className="activity-toggle"><span className="legend-icon"><ActivityIcon size={15} /></span><span>Recent hotspots</span>
              <input type="checkbox" role="switch" checked={activityEnabled} onChange={event => setActivityEnabled(event.target.checked)} />
              <i aria-hidden="true" />
            </label>
            <FileFilters filter={filter} count={matchingFiles?.size ?? city.files.length} onFilter={setFilter} />
          </section>
        </aside>

        {help && <section className="panel help-popover" id="map-help" role="region" aria-label="Map controls help">
          <div className="legend-head"><h3>Map controls</h3><button className="icon-button" type="button" aria-label="Close help" onClick={() => setHelp(false)}><X size={16} /></button></div>
          <p>Drag to rotate. Right-drag to pan. Scroll or pinch to zoom. Hover for a preview or click a building to keep its details open.</p>
          <p>Press <kbd>/</kbd> to find a file and <kbd>Esc</kbd> to clear the selection.</p>
        </section>}

        {current && <section className="panel detail" aria-label="Selected file">
          <div className="detail-top"><span><FileCode2 size={15} /> Selected file</span>
            <button className="icon-button" type="button" aria-label="Close file details" onClick={() => setSelection(null)}><X size={17} /></button>
          </div>
          <h2>{current.path.split('/').at(-1)}</h2>
          <p className="detail-path"><Folder size={15} />{districtOf(current.path)}</p>
          <dl>
            <div><dt>File size</dt><dd>{fileSize(current.size)}</dd></div>
            <div><dt>Recent changes</dt><dd>{activity ? (activity.partial ? '≥' : '') + touched : scanning ? 'Scanning…' : 'Unavailable'}</dd></div>
          </dl>
          <div className="detail-actions">
            <button type="button" className="button" onClick={() => jump(current.path)}><LocateFixed size={16} /> Focus</button>
            {city.url && <a className="button" href={githubFileUrl(city, current.path)} target="_blank" rel="noreferrer">GitHub <ExternalLink size={14} /></a>}
          </div>
          {isDependencySource(current.path) && <button type="button" className="button dependency-toggle" aria-expanded={importsEnabled}
            onClick={() => setImportsEnabled(!importsEnabled)}><GitFork size={16} /> Dependency view</button>}
          {importPath && <ImportsPanel data={activeImports?.data ?? null} error={activeImports?.error ?? ''} onFocus={jump} />}
          <InsidePanel city={city} path={current.path} entry={sources.entries[current.path]} demo={!sources.available} note={notes?.[current.path]}
            lang={lang} tr={tr} onOpenCode={() => openCode(current.path)} />
        </section>}

        {explorer === 'timeline' && <CommitTimeline commits={timeline} index={timelineIndex} onIndex={setCommitIndex}
          onFocus={jump} onClose={() => setExplorer(null)} repoUrl={city.url} pending={scanning} error={activityError} />}

        <div className="map-tools" aria-label="Camera controls">
          <button type="button" className="icon-button" title="Zoom in" aria-label="Zoom in" onClick={() => controls.current?.zoom(.82)}><Plus size={19} /></button>
          <button type="button" className="icon-button" title="Zoom out" aria-label="Zoom out" onClick={() => controls.current?.zoom(1.22)}><Minus size={19} /></button>
          <span />
          <button type="button" className="icon-button" title="Toggle top view" aria-label="Toggle top view" onClick={() => controls.current?.top()}><Layers3 size={18} /></button>
          <button type="button" className="icon-button" title="Reset view" aria-label="Reset view" onClick={() => controls.current?.reset()}><RotateCcw size={17} /></button>
        </div>

        <div className="map-guide"><span className="guide-marker" /> Hover for file details · Click to pin</div>
        {explorer !== 'timeline' && <BuildBar stages={stages} state={build} lang={lang} tr={tr} scheme={scheme} onScheme={chooseScheme} onToggle={toggleBuild} onSeek={seekBuild}
          mode={buildMode} onMode={city.sha ? setBuildMode : undefined}
          recording={recording} onVideo={plan && videoType() ? toggleVideo : undefined}
          modeStatus={buildMode !== 'history' ? '' : currentHistory?.error ?? (usingHistory ? '' : 'Reading the commit history…')}
          onSkip={() => controls.current?.buildFinish()} onReplay={() => setReplay(value => value + 1)} onSpeed={cycleSpeed}
          onPoster={() => setPosterOpen(true)} />}
        {posterOpen && <PosterModal city={city} stages={stages} lang={lang} translate={translateNow} capture={capture} onClose={() => setPosterOpen(false)} />}
        <div className="map-status" role="status">
          {notice ? <span>{notice}</span> : scanning ? <><LoaderCircle className="spin" size={15} /> Scanning recent commits…</> :
            activityError ? <span>{activityError}</span> :
            activity ? <><ActivityIcon size={15} /> {city === demo ? 'Sample commit activity' : activity.scanned + ' recent commits scanned'}
              {activity.partial && ' · Partial activity'}
            </> : <span>Up to {COMMIT_WINDOW} recent commits</span>}
        </div>
      </main>}
      {(view === 'city' || view === 'code') && !askOpen && <button type="button" className="ask-fab" onClick={() => setAskOpen(true)}>
        <MessageCircleQuestion size={18} /> {tr('Ask the city')}
      </button>}
      {askOpen && (view === 'city' || view === 'code') && <AskPanel city={city} ai={ai} code={langCode} tr={tr} summary={aiSummaryText || (city.preview?.description ?? '')}
        focus={view === 'code' ? codePath : selection} read={sources.read} onClose={() => setAskOpen(false)} onSettings={() => setAiOpen(true)}
        onOpenFile={path => { if (view === 'code') setCodePath(path); else jump(path); }} />}
      {aiOpen && <AiSettingsDialog ai={ai} tr={tr} onClose={() => setAiOpen(false)} />}
      {badgeOpen && city.url && <BadgeDialog repo={city.fullName} tr={tr} onClose={() => setBadgeOpen(false)} />}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
