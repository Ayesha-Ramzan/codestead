import { ChevronLeft, ChevronRight, FileCode2, GitCommitHorizontal, GitFork, LocateFixed, X } from 'lucide-react';
import { categories, makeTour, type FileFilter } from './explorer';
import type { CityCommit, Dependencies } from './model';

export function FileFilters({ filter, count, onFilter }: {
  filter: FileFilter; count: number; onFilter(filter: FileFilter): void;
}) {
  return <div className="filter-group">
    <div className="filter-heading"><span>File types</span><span aria-live="polite">{count.toLocaleString()} files</span></div>
    <div className="filter-options" role="group" aria-label="File types">
      {categories.map(category => <button type="button" key={category.id} aria-pressed={filter === category.id}
        onClick={() => onFilter(category.id)}>{category.label}</button>)}
    </div>
  </div>;
}

export function RepoTour({ stops, index, onStep, onClose }: {
  stops: ReturnType<typeof makeTour>; index: number; onStep(index: number): void; onClose(): void;
}) {
  const stop = stops[index];
  return <section className="panel tour-panel" aria-label="Repo tour">
    <div className="legend-head">
      <h3>Repo tour</h3>
      <button type="button" className="icon-button" onClick={onClose} aria-label="Close repo tour"><X size={16} /></button>
    </div>
    {stop ? <>
      <p className="tour-title" aria-live="polite">{stop.title}</p>
      <button type="button" className="tour-file" onClick={() => onStep(index)}><LocateFixed size={15} /><span>{stop.path}</span></button>
      <p className="feature-note">{stop.description}</p>
      <div className="step-controls">
        <button type="button" className="icon-button" onClick={() => onStep(index - 1)} disabled={index === 0} aria-label="Previous stop"><ChevronLeft size={17} /></button>
        <span>{index + 1} of {stops.length}</span>
        {index + 1 < stops.length ?
          <button type="button" className="button" onClick={() => onStep(index + 1)}>Next stop</button> :
          <button type="button" className="button" onClick={onClose}>Finish</button>}
      </div>
    </> : <p className="feature-note">There are no documentation, source or test files in this map.</p>}
  </section>;
}

const formatDate = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' });

export function CommitTimeline({ commits, index, onIndex, onFocus, onClose, repoUrl, pending, error }: {
  commits: CityCommit[]; index: number; onIndex(index: number): void; onFocus(path: string): void;
  onClose(): void; repoUrl: string; pending: boolean; error: string;
}) {
  const commit = commits[index];
  const parsed = Date.parse(commit?.date ?? '');
  return <section className="panel timeline" aria-label="Commit timeline">
    <div className="timeline-head">
      <h3><GitCommitHorizontal size={18} />Commit timeline</h3>
      <button type="button" className="icon-button" onClick={onClose} aria-label="Close timeline"><X size={16} /></button>
    </div>
    {commit ? <>
      <div className="timeline-range">
        <button type="button" className="icon-button" onClick={() => onIndex(index - 1)} disabled={index === 0} aria-label="Older commit"><ChevronLeft size={17} /></button>
        <input type="range" aria-label="Timeline commit" min={0} max={Math.max(1, commits.length - 1)} step={1}
          value={index} disabled={commits.length === 1} onChange={event => onIndex(Number(event.target.value))}
          aria-valuetext={'Commit ' + (index + 1) + ' of ' + commits.length + ', ' + commit.message} />
        <button type="button" className="icon-button" onClick={() => onIndex(index + 1)} disabled={index + 1 >= commits.length} aria-label="Newer commit"><ChevronRight size={17} /></button>
        <span>{index + 1} / {commits.length}</span>
      </div>
      <div className="commit-summary" aria-live="polite">
        <p title={commit.message}>{commit.message || 'Commit'}</p>
        <div>{repoUrl ? <a href={repoUrl + '/commit/' + commit.sha} target="_blank" rel="noreferrer">{commit.sha.slice(0, 7)}</a> : <span>{commit.sha}</span>}
          {Number.isFinite(parsed) && <time dateTime={commit.date}>{formatDate.format(parsed)}</time>}
          {commit.paths && <span>{commit.partial ? 'At least ' : ''}{commit.paths.length} mapped {commit.paths.length === 1 ? 'file' : 'files'}</span>}
        </div>
      </div>
      {commit.paths === null ? <p className="feature-note">Changed files were unavailable for this commit.</p> :
        commit.paths.length === 0 ? <p className="feature-note">No files in this commit appear in the current map.</p> :
          <div className="path-list timeline-paths" aria-label="Files changed in this commit">
            {commit.paths.map(path => <button type="button" key={path} title={path} onClick={() => onFocus(path)}><FileCode2 size={14} /><span>{path}</span></button>)}
          </div>}
    </> : <p className="feature-note" role="status">{pending ? 'Scanning recent commits…' : error || 'No recent commits to display.'}</p>}
  </section>;
}

export function ImportsPanel({ data, error, onFocus }: {
  data: Dependencies | null; error: string; onFocus(path: string): void;
}) {
  return <div className="imports-panel">
    <h3><GitFork size={16} />Local imports {data && <span>{data.paths.length}</span>}</h3>
    {error ? <p className="feature-note" role="status">{error}</p> :
      data ? <>
        {data.paths.length > 0 ?
          <div className="path-list" aria-label="Local imports">{data.paths.map(path =>
            <button type="button" key={path} title={path} onClick={() => onFocus(path)}><FileCode2 size={14} /><span>{path}</span></button>
          )}</div> : <p className="feature-note">No relative imports resolved to mapped files.</p>}
        {data.unresolved > 0 && <p className="feature-note">{data.unresolved} relative {data.unresolved === 1 ? 'import is' : 'imports are'} outside the map or could not be resolved.</p>}
      </> : <p className="feature-note" role="status">Reading local imports…</p>}
  </div>;
}
