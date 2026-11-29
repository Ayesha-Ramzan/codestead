import { useEffect, useMemo, useState } from 'react';
import { Bot, KeyRound, RefreshCw } from 'lucide-react';
import { aiLanguage, type useAi } from './ai';
import { makeTour } from './explorer';
import { Boxes, Compass, Layers3, Lightbulb, LoaderCircle, Sparkles } from 'lucide-react';
import { manifestFiles, summarize, type Lang } from './analyze';
import type { CityData, RepositoryReadme } from './model';
import type { RepoReader } from './ProjectReview';
import { direction, languages, type Translate } from './i18n';

const ui = {
  what: { en: 'What is this project?', ur: 'Yeh project kya hai?' },
  how: { en: 'How it works', ur: 'Yeh kaise kaam karta hai' },
  inside: { en: 'What is inside the codebase', ur: 'Codebase ke andar kya hai' },
  built: { en: 'Built with', ur: 'Kin cheezon se bana hai' },
  does: { en: 'What the app does', ur: 'App kya kya karti hai' },
  readme: { en: 'Features from the README', ur: 'README ke mutabiq features' },
  files: { en: 'files', ur: 'files' },
  none: { en: 'No clear features could be detected. Open the README for details.', ur: 'Koi wazeh feature detect nahi hua. Tafseel ke liye README dekhein.' },
  loading: { en: 'Reading the repository…', ur: 'Repository parh raha hoon…' },
  note: { en: 'Generated from file names, manifests and the README, not by an AI model.', ur: 'File names, manifests aur README se banaya gaya hai, AI model se nahi.' }
} as const;

interface AiSummaryData { oneLiner?: string; whatItIs?: string; howItWorks?: string[]; features?: string[]; techStack?: string[]; audience?: string; gettingStarted?: string[] }
const aiCache = new Map<string, AiSummaryData>();
const list = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).slice(0, 8) : [];

function AiSummary({ city, code, tr, ai, readme, manifests, request, onSettings, onText }: {
  city: CityData; code: string; tr: Translate; ai: ReturnType<typeof useAi>; readme: string; manifests: Record<string, string>;
  request: RepoReader; onSettings(): void; onText?(text: string): void;
}) {
  const key = city.fullName + '@' + city.sha + '@' + code + '@' + (ai.state.label ?? '') + (ai.state.model ?? '');
  const [state, setState] = useState<{ key: string; data?: AiSummaryData; error?: string } | null>(() => aiCache.has(key) ? { key, data: aiCache.get(key) } : null);
  const [attempt, setAttempt] = useState(0);
  const current = state?.key === key ? state : null;

  useEffect(() => {
    if (!ai.ready || !city.sha) return;
    if (aiCache.has(key) && attempt === 0) { setState({ key, data: aiCache.get(key) }); return; }
    const controller = new AbortController();
    setState({ key });
    void (async () => {
      try {
        const sampled = makeTour(city.files).map(stop => stop.path).filter(path => !/readme/i.test(path)).slice(0, 3);
        const samples = await Promise.all(sampled.map(async path => ({ path,
          text: await request<RepositoryReadme>(city.fullName, controller.signal, { rev: city.sha, sourceFile: path }).then(value => value.text, () => '') })));
        const { result } = await ai.run<AiSummaryData>('summary', {
          repo: city.fullName, language: aiLanguage(code), description: city.preview?.description ?? '', readme, manifests,
          files: city.files.map(file => file.path), samples: samples.filter(item => item.text)
        }, controller.signal);
        aiCache.set(key, result);
        if (!controller.signal.aborted) setState({ key, data: result });
      } catch (problem) {
        if (!controller.signal.aborted) setState({ key, error: problem instanceof Error ? problem.message : 'The AI summary failed.' });
      }
    })();
    return () => controller.abort();
    // readme/manifests are stable for a revision; key covers language and model.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ai.ready, attempt]);

  useEffect(() => {
    const data = current?.data;
    if (data) onText?.([data.oneLiner, data.whatItIs, ...(list(data.features))].filter(Boolean).join(' '));
  }, [current?.data, onText]);

  if (!ai.ready) return <section className="summary-card ai-card ai-cta">
    <h3><Bot size={17} />{tr('Get a smarter summary with AI')}</h3>
    <p>{tr('Add any AI provider key (a free Google Gemini key works) and Codestead will read the code and explain this app in your language.')}</p>
    <button type="button" className="button load-button" onClick={onSettings}><KeyRound size={15} /> {tr('AI settings')}</button>
  </section>;
  const data = current?.data;
  return <section className="summary-card ai-card" aria-busy={!data && !current?.error}>
    <header>
      <h3><Bot size={17} />{tr('AI summary')}</h3>
      <span className="ai-meta">{ai.state.label}{ai.state.model ? ' · ' + ai.state.model : ''}</span>
      {(data || current?.error) && <button type="button" className="icon-button" onClick={() => { aiCache.delete(key); setAttempt(value => value + 1); }} aria-label={tr('Regenerate')} title={tr('Regenerate')}><RefreshCw size={15} /></button>}
    </header>
    {current?.error ? <p className="ai-error" role="alert">{current.error}</p> : !data ? <p className="code-note" role="status"><LoaderCircle className="spin" size={15} /> {tr('AI is reading the README and key files…')}</p> : <div className="ai-summary">
      {data.oneLiner && <p className="ai-lead">{data.oneLiner}</p>}
      {data.whatItIs && <p>{data.whatItIs}</p>}
      <div className="ai-columns">
        {list(data.howItWorks).length > 0 && <div><h4>{tr('How it works')}</h4><ol>{list(data.howItWorks).map(item => <li key={item}>{item}</li>)}</ol></div>}
        {list(data.features).length > 0 && <div><h4>{tr('Features')}</h4><ul>{list(data.features).map(item => <li key={item}>{item}</li>)}</ul></div>}
        {list(data.gettingStarted).length > 0 && <div><h4>{tr('Getting started')}</h4><ol>{list(data.gettingStarted).map(item => <li key={item}>{item}</li>)}</ol></div>}
      </div>
      {(list(data.techStack).length > 0 || data.audience) && <div className="ai-footer">
        {list(data.techStack).map(item => <span key={item}>{item}</span>)}
        {data.audience && <em>{data.audience}</em>}
      </div>}
    </div>}
  </section>;
}

export function SummaryView({ city, lang, code, tr, request, ai, onAiSettings, onAiText }: {
  city: CityData; lang: Lang; code: string; tr: Translate; request: RepoReader;
  ai: ReturnType<typeof useAi>; onAiSettings(): void; onAiText?(text: string): void;
}) {
  const [data, setData] = useState<{ key: string; readme: string; manifests: Record<string, string> } | null>(null);

  useEffect(() => {
    if (!city.sha) return;
    const controller = new AbortController();
    const read = (query: Record<string, string>) => request<RepositoryReadme>(city.fullName, controller.signal, { rev: city.sha, ...query })
      .then(value => value.text).catch(() => '');
    const present = manifestFiles.filter(name => city.files.some(file => file.path === name));
    void Promise.all([
      city.preview?.readme ? read({ readme: '1' }) : Promise.resolve(''),
      ...present.map(name => read({ sourceFile: name }))
    ]).then(([readme, ...texts]) => {
      if (controller.signal.aborted) return;
      setData({ key: city.sha, readme, manifests: Object.fromEntries(present.map((name, index) => [name, texts[index]])) });
    });
    return () => controller.abort();
  }, [city, request]);

  const summary = useMemo(() => data?.key === city.sha ? summarize(city, data.readme, data.manifests) : null, [city, data]);

  if (!city.sha) return <main className="summary-view" dir={direction(code)}><div className="summary-empty">
    <Sparkles size={26} /><p>{tr(lang === 'en' ? 'Paste a GitHub repository above to get its summary.' : 'Summary ke liye upar GitHub repository paste karein.')}</p>
  </div></main>;
  if (!summary) return <main className="summary-view" dir={direction(code)}><div className="summary-empty" role="status">
    <LoaderCircle className="spin" size={24} /><p>{tr(ui.loading[lang])}</p>
  </div></main>;

  return <main className="summary-view" dir={direction(code)}>
    <header className="summary-hero">
      <span className="eyebrow"><Sparkles size={14} />{tr(lang === 'en' ? 'Short summary' : 'Mukhtasar khulasa')} · {languages.find(item => item.code === code)?.label}</span>
      <h2>{city.fullName}</h2>
      <p>{tr(summary.oneLiner[lang])}</p>
      <div className="summary-chips">
        {summary.stack.map(item => <span key={item}>{item}</span>)}
      </div>
    </header>

    {data && <AiSummary city={city} code={code} tr={tr} ai={ai} readme={data.readme} manifests={data.manifests} request={request}
      onSettings={onAiSettings} onText={onAiText} />}

    <div className="summary-grid">
      <section className="summary-card">
        <h3><Compass size={17} />{tr(ui.how[lang])}</h3>
        <ol>{summary.how.map((item, index) => <li key={index}>{tr(item[lang])}</li>)}</ol>
      </section>

      <section className="summary-card">
        <h3><Boxes size={17} />{tr(ui.inside[lang])}</h3>
        <ul className="summary-folders">
          {summary.structure.map(item => <li key={item.folder}>
            <code>{item.folder}</code><span>{item.count} {tr(ui.files[lang])}</span>
            {item.note[lang] && <em>{tr(item.note[lang])}</em>}
          </li>)}
        </ul>
      </section>

      <section className="summary-card">
        <h3><Layers3 size={17} />{tr(ui.built[lang])}</h3>
        <div className="language-bar" aria-hidden="true">
          {summary.languages.map((item, index) => <i key={item.name} style={{ width: item.share * 100 + '%', background: `var(--c${index % 6})` }} />)}
        </div>
        <ul className="language-legend">
          {summary.languages.map((item, index) => <li key={item.name}><i style={{ background: `var(--c${index % 6})` }} />{item.name} <b>{Math.round(item.share * 100)}%</b></li>)}
        </ul>
      </section>

      <section className="summary-card">
        <h3><Lightbulb size={17} />{tr(ui.does[lang])}</h3>
        {summary.capabilities.length || summary.readmeFeatures.length ? <>
          {summary.capabilities.length > 0 && <ul>{summary.capabilities.map((item, index) => <li key={index}>{tr(item[lang])}</li>)}</ul>}
          {summary.readmeFeatures.length > 0 && <>
            <h4>{tr(ui.readme[lang])}</h4>
            <ul>{summary.readmeFeatures.map(item => <li key={item}>{tr(item)}</li>)}</ul>
          </>}
        </> : <p>{tr(ui.none[lang])}</p>}
      </section>
    </div>
    <p className="summary-note">{tr(ui.note[lang])}</p>
  </main>;
}
