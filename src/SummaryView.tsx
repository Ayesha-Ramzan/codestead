import { useEffect, useMemo, useState } from 'react';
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

export function SummaryView({ city, lang, code, tr, request }: { city: CityData; lang: Lang; code: string; tr: Translate; request: RepoReader }) {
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
