import { useEffect, useMemo, useState } from 'react';
import { Box, ChevronDown, ChevronRight, Code2, ExternalLink, FileCode2, Folder, LoaderCircle, Maximize2, Search } from 'lucide-react';
import { describeFile, type Lang } from './analyze';
import type { Translate } from './i18n';
import { districtOf, fileSize, githubFileUrl, type CityData } from './model';
import type { SourceEntry } from './useSources';

const words = {
  loading: { en: 'Reading the code…', ur: 'Code parh raha hoon…' },
  demo: { en: 'The demo city has no real code. Open a GitHub repository to read every file.', ur: 'Demo shehar mein asli code nahi hai. Har file parhne ke liye koi GitHub repository kholein.' },
  partial: { en: 'Showing the first part of this file.', ur: 'Is file ka pehla hissa dikhaya ja raha hai.' },
  empty: { en: 'This file is empty.', ur: 'Yeh file khaali hai.' },
  inside: { en: 'Inside this building', ur: 'Is building ke andar' },
  allCode: { en: 'Open in Code tab', ur: 'Code tab mein kholein' },
  find: { en: 'Find a file', ur: 'File dhoondein' },
  showCity: { en: 'Show in city', ur: 'Shehar mein dikhayein' },
  files: { en: 'files', ur: 'files' },
  pick: { en: 'Choose a file to read its code.', ur: 'Code parhne ke liye koi file chunein.' },
  title: { en: 'All code', ur: 'Saara code' }
} as const;

export function CodeBlock({ entry, demo, lang, tr, maxHeight }: {
  entry: SourceEntry | undefined; demo: boolean; lang: Lang; tr: Translate; maxHeight?: number;
}) {
  if (demo) return <p className="code-note">{tr(words.demo[lang])}</p>;
  if (!entry) return <p className="code-note" role="status"><LoaderCircle className="spin" size={14} /> {tr(words.loading[lang])}</p>;
  if (entry.error) return <p className="code-note" role="alert">{entry.error}</p>;
  const lines = (entry.text ?? '').replace(/\n$/, '').split('\n');
  return <>
    <pre className="code-block" style={maxHeight ? { maxHeight } : undefined}>
      {entry.text ? lines.map((line, index) => <span key={index}><i>{index + 1}</i>{line || ' '}{'\n'}</span>) : tr(words.empty[lang])}
    </pre>
    {entry.partial && <p className="code-note">{tr(words.partial[lang])}</p>}
  </>;
}

export function InsidePanel({ city, path, entry, demo, lang, tr, note, onOpenCode }: {
  city: CityData; path: string; entry: SourceEntry | undefined; demo: boolean; lang: Lang; tr: Translate; note?: string; onOpenCode(): void;
}) {
  return <div className="inside-panel">
    <h3><Code2 size={16} />{tr(words.inside[lang])}</h3>
    <p className="inside-what">{note ?? tr(describeFile(path, lang))}</p>
    <CodeBlock entry={entry} demo={demo} lang={lang} tr={tr} maxHeight={300} />
    {!demo && <div className="inside-actions">
      <button type="button" className="button" onClick={onOpenCode}><Maximize2 size={15} /> {tr(words.allCode[lang])}</button>
      <a className="button" href={githubFileUrl(city, path)} target="_blank" rel="noreferrer">GitHub <ExternalLink size={14} /></a>
    </div>}
  </div>;
}

export function CodeView({ city, entries, load, demo, lang, tr, initial, onShowInCity }: {
  city: CityData; entries: Record<string, SourceEntry>; load(path: string): void; demo: boolean;
  lang: Lang; tr: Translate; initial: string | null; onShowInCity(path: string): void;
}) {
  const [active, setActive] = useState(initial ?? city.files[0]?.path ?? '');
  const [query, setQuery] = useState('');
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const folders = useMemo(() => {
    const groups = new Map<string, string[]>();
    const needle = query.trim().toLowerCase();
    for (const file of city.files) {
      if (needle && !file.path.toLowerCase().includes(needle)) continue;
      const folder = districtOf(file.path);
      groups.set(folder, [...(groups.get(folder) ?? []), file.path]);
    }
    return [...groups].sort((a, b) => a[0] === '(root)' ? -1 : b[0] === '(root)' ? 1 : a[0].localeCompare(b[0]));
  }, [city.files, query]);
  const file = city.files.find(item => item.path === active);

  useEffect(() => { if (initial) setActive(initial); }, [initial]);
  useEffect(() => { if (active) load(active); }, [active, load]);

  function toggle(folder: string) {
    setClosed(previous => {
      const next = new Set(previous);
      if (next.has(folder)) next.delete(folder); else next.add(folder);
      return next;
    });
  }

  return <main className="code-view">
    <aside className="code-tree" aria-label={tr(words.title[lang])}>
      <div className="code-tree-head"><strong>{tr(words.title[lang])}</strong><span>{city.files.length} {tr(words.files[lang])}</span></div>
      <label className="code-search"><Search size={15} /><input value={query} onChange={event => setQuery(event.target.value)}
        placeholder={tr(words.find[lang])} aria-label={tr(words.find[lang])} /></label>
      <div className="code-tree-list">
        {!folders.length && <p className="code-note code-empty" role="status">{lang === 'en' ? tr('No files match your search.') : 'Is naam ki koi file nahi mili.'}</p>}
        {folders.map(([folder, paths]) => <div key={folder} className="code-folder">
          <button type="button" className="code-folder-name" onClick={() => toggle(folder)} aria-expanded={!closed.has(folder) || !!query}>
            {closed.has(folder) && !query ? <ChevronRight size={14} /> : <ChevronDown size={14} />}<Folder size={14} /><span>{folder}</span><em>{paths.length}</em>
          </button>
          {(!closed.has(folder) || query) && paths.map(path => <button type="button" key={path} className="code-file" aria-pressed={path === active}
            onClick={() => setActive(path)} title={path}><FileCode2 size={14} /><span>{path.split('/').at(-1)}</span></button>)}
        </div>)}
      </div>
    </aside>
    <section className="code-main">
      {file ? <>
        <header className="code-main-head">
          <div><strong>{file.path}</strong><span>{fileSize(file.size)} · {tr(describeFile(file.path, lang))}</span></div>
          <div className="code-main-actions">
            <button type="button" className="button" onClick={() => onShowInCity(file.path)}><Box size={15} /> {tr(words.showCity[lang])}</button>
            {!demo && <a className="button" href={githubFileUrl(city, file.path)} target="_blank" rel="noreferrer">GitHub <ExternalLink size={14} /></a>}
          </div>
        </header>
        <CodeBlock entry={entries[file.path]} demo={demo} lang={lang} tr={tr} />
      </> : <p className="code-note">{tr(words.pick[lang])}</p>}
    </section>
  </main>;
}
