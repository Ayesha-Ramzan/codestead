import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Bot, CheckCircle2, ExternalLink, KeyRound, LoaderCircle, MessageCircleQuestion, Send, Sparkles, Trash2, X } from 'lucide-react';
import { aiLanguage, connectAi, saveSettings, type AiConnection, type AiSettings, type useAi } from './ai';
import { fileKind, makeTour } from './explorer';
import type { Translate } from './i18n';
import type { CityData } from './model';

type Ai = ReturnType<typeof useAi>;

const providerOptions = [
  ['', 'Detect from key'], ['google', 'Google Gemini'], ['openai', 'OpenAI'], ['anthropic', 'Anthropic Claude'], ['groq', 'Groq'],
  ['openrouter', 'OpenRouter'], ['mistral', 'Mistral'], ['xai', 'xAI Grok'], ['deepseek', 'DeepSeek'], ['together', 'Together AI'],
  ['custom', 'Other (OpenAI-compatible URL)']
] as const;

export function AiSettingsDialog({ ai, tr, onClose }: { ai: Ai; tr: Translate; onClose(): void }) {
  const [key, setKey] = useState(ai.settings?.key ?? '');
  const [provider, setProvider] = useState(ai.settings?.provider ?? '');
  const [baseUrl, setBaseUrl] = useState(ai.settings?.baseUrl ?? '');
  const [model, setModel] = useState(ai.settings?.model ?? '');
  const [connection, setConnection] = useState<AiConnection | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [onClose]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const settings: AiSettings = { key: key.trim(), provider: provider || undefined, model: model || undefined, baseUrl: provider === 'custom' ? baseUrl.trim() : undefined };
      const result = await connectAi(settings);
      setConnection(result);
      setModel(result.model);
      saveSettings({ ...settings, provider: result.provider, model: result.model, label: result.label });
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not connect.');
    } finally {
      setBusy(false);
    }
  }

  function chooseModel(next: string) {
    setModel(next);
    if (ai.settings) saveSettings({ ...ai.settings, model: next });
  }

  return createPortal(<div className="dialog-backdrop" role="dialog" aria-modal="true" aria-labelledby="ai-title" onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <form className="dialog ai-dialog" onSubmit={submit}>
      <header>
        <h2 id="ai-title"><Sparkles size={18} /> {tr('AI settings')}</h2>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button>
      </header>
      <p className="dialog-lead">{tr('Paste an API key from any AI provider. Codestead detects the provider and picks a fast model from your account.')}</p>
      {ai.state.source === 'server' && !ai.settings && <p className="ai-server-note"><CheckCircle2 size={15} /> {tr('This server already has AI set up')} ({ai.state.label} · {ai.state.model}). {tr('Add your own key only if you want to use it instead.')}</p>}
      <label className="field">
        <span>{tr('API key')}</span>
        <div className="field-input"><KeyRound size={16} /><input ref={input} type="password" value={key} onChange={event => { setKey(event.target.value); setConnection(null); }}
          placeholder="AIza…  sk-…  sk-ant-…  gsk_…" autoComplete="off" spellCheck={false} required minLength={8} /></div>
      </label>
      <details className="field-advanced" open={Boolean(provider)}>
        <summary>{tr('Advanced')}</summary>
        <label className="field">
          <span>{tr('Provider')}</span>
          <select value={provider} onChange={event => { setProvider(event.target.value); setConnection(null); }}>
            {providerOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        {provider === 'custom' && <label className="field">
          <span>{tr('Base URL (OpenAI-compatible)')}</span>
          <input value={baseUrl} onChange={event => setBaseUrl(event.target.value)} placeholder="https://api.example.com/v1" required />
        </label>}
      </details>
      {connection && <label className="field">
        <span>{tr('Model')} · {connection.label}</span>
        <select value={model} onChange={event => chooseModel(event.target.value)}>
          {(connection.models.length ? connection.models : [connection.model]).map(item => <option key={item} value={item}>{item}</option>)}
        </select>
      </label>}
      {connection && <p className="ai-ok" role="status"><CheckCircle2 size={15} /> {tr('Connected to')} {connection.label}. {tr('AI features are on.')}</p>}
      {error && <p className="ai-error" role="alert">{error}</p>}
      <p className="dialog-note">{tr('Your key is saved only in this browser and is sent only to this Codestead server, which calls the provider. It is never stored on GitHub.')}{' '}
        <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">{tr('Get a free Google Gemini key')} <ExternalLink size={12} /></a></p>
      <footer>
        {ai.settings && <button type="button" className="button" onClick={() => { saveSettings(null); setKey(''); setConnection(null); }}><Trash2 size={15} /> {tr('Remove key')}</button>}
        <button type="submit" className="button load-button" disabled={busy || key.trim().length < 8}>
          {busy ? <LoaderCircle className="spin" size={16} /> : <CheckCircle2 size={16} />} {tr(busy ? 'Connecting…' : 'Connect & save')}
        </button>
      </footer>
    </form>
  </div>, document.body);
}

/** Turns `path` mentions into buttons when the path is a file in the city. */
function linkFiles(text: string, files: Set<string>, onOpen: (path: string) => void): ReactNode[] {
  return text.split(/(`[^`\n]+`)/g).map((part, index) => {
    const inner = part.startsWith('`') && part.endsWith('`') ? part.slice(1, -1) : null;
    if (inner && files.has(inner)) return <button type="button" key={index} className="file-chip" onClick={() => onOpen(inner)}>{inner}</button>;
    if (inner) return <code key={index}>{inner}</code>;
    return <span key={index}>{part}</span>;
  });
}

function relevantFiles(city: CityData, question: string, focus: string | null) {
  const words = question.toLowerCase().split(/[^a-z0-9_]+/).filter(word => word.length > 2);
  const scored = city.files.filter(file => fileKind(file.path) !== 'other' || /readme/i.test(file.path)).map(file => {
    const path = file.path.toLowerCase();
    const score = words.reduce((sum, word) => sum + (path.includes(word) ? 3 : 0), 0) + (file.path === focus ? 20 : 0);
    return { path: file.path, score, size: file.size };
  }).filter(item => item.score > 0 && item.size < 120_000).sort((a, b) => b.score - a.score).map(item => item.path);
  const tour = makeTour(city.files).map(stop => stop.path);
  return [...new Set([...(focus ? [focus] : []), ...scored, ...tour])].slice(0, 6);
}

interface Turn { role: 'user' | 'assistant'; text: string; error?: boolean }

export function AskPanel({ city, ai, code, tr, summary, focus, read, onOpenFile, onClose, onSettings }: {
  city: CityData; ai: Ai; code: string; tr: Translate; summary: string; focus: string | null;
  read(path: string): Promise<{ text?: string }>; onOpenFile(path: string): void; onClose(): void; onSettings(): void;
}) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const files = useMemo(() => new Set(city.files.map(file => file.path)), [city.files]);
  const suggestions = [
    'What does this project do, in simple words?',
    'Where does the app start running?',
    focus ? 'Explain ' + focus + ' line by line.' : 'Which files should I read first?',
    'How could I add a new feature to this project?'
  ];

  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight, behavior: 'smooth' }); }, [turns, busy]);

  async function ask(text: string) {
    const value = text.trim();
    if (!value || busy) return;
    setQuestion('');
    const history = turns.filter(turn => !turn.error).map(turn => ({ role: turn.role, text: turn.text }));
    setTurns(previous => [...previous, { role: 'user', text: value }]);
    setBusy(true);
    try {
      const paths = relevantFiles(city, value, focus);
      const sources = (await Promise.all(paths.map(async path => ({ path, text: (await read(path)).text ?? '' })))).filter(item => item.text);
      const { result } = await ai.run<{ answer: string }>('ask', {
        repo: city.fullName, language: aiLanguage(code), question: value, history, summary,
        files: city.files.map(file => file.path), sources
      });
      setTurns(previous => [...previous, { role: 'assistant', text: result.answer || tr('No answer came back. Try asking again.') }]);
    } catch (problem) {
      setTurns(previous => [...previous, { role: 'assistant', text: problem instanceof Error ? problem.message : 'The AI request failed.', error: true }]);
    } finally {
      setBusy(false);
    }
  }

  return <aside className="ask-panel" aria-label={tr('Ask the city')}>
    <header>
      <h3><MessageCircleQuestion size={17} /> {tr('Ask the city')}</h3>
      <button type="button" className="icon-button" onClick={onClose} aria-label="Close"><X size={17} /></button>
    </header>
    {!ai.ready ? <div className="ask-empty">
      <Bot size={26} />
      <p>{tr('Add an AI key to ask questions about this repository. A free Google Gemini key works.')}</p>
      <button type="button" className="button load-button" onClick={onSettings}><KeyRound size={15} /> {tr('AI settings')}</button>
    </div> : !city.sha ? <div className="ask-empty"><Bot size={26} /><p>{tr('Open a GitHub repository first. The demo city has no real code to read.')}</p></div> : <>
      <div className="ask-list" ref={list} aria-live="polite">
        {!turns.length && <div className="ask-suggestions">
          <p>{tr('Ask anything about')} <strong>{city.fullName}</strong>{focus ? <> · {tr('focused on')} <code>{focus.split('/').at(-1)}</code></> : null}</p>
          {suggestions.map(item => <button type="button" key={item} onClick={() => void ask(tr(item))}>{tr(item)}</button>)}
        </div>}
        {turns.map((turn, index) => <div key={index} className={'ask-turn ' + turn.role + (turn.error ? ' error' : '')}>
          {turn.role === 'assistant' && !turn.error ? linkFiles(turn.text, files, onOpenFile) : turn.text}
        </div>)}
        {busy && <div className="ask-turn assistant pending"><LoaderCircle className="spin" size={15} /> {tr('Reading the code…')}</div>}
      </div>
      <form className="ask-form" onSubmit={event => { event.preventDefault(); void ask(question); }}>
        <input value={question} onChange={event => setQuestion(event.target.value)} placeholder={tr('Ask about this code…')} aria-label={tr('Ask about this code…')} maxLength={1000} />
        <button type="submit" className="icon-button" disabled={busy || !question.trim()} aria-label={tr('Send')}><Send size={16} /></button>
      </form>
      <p className="ask-meta">{ai.state.label}{ai.state.model ? ' · ' + ai.state.model : ''}</p>
    </>}
  </aside>;
}
