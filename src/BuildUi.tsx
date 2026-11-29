import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, FastForward, Video, Square, Image as ImageIcon, Palette, Pause, Play, RotateCcw, SkipBack, SkipForward, X } from 'lucide-react';
import { brand, languageShare, type Lang, type Stage } from './analyze';
import type { CityScheme } from './CityScene';
import type { Translate } from './i18n';
import { drawPoster, POSTER_HEIGHT, POSTER_WIDTH, posterLabels, SCENE_HEIGHT, SCENE_WIDTH } from './poster';
import type { CityData } from './model';

export interface BuildState { stage: number; playing: boolean; done: boolean; speed: number }

const text = {
  step: { en: 'Step', ur: 'Marhala' },
  of: { en: 'of', ur: 'mein se' },
  pause: { en: 'Pause', ur: 'Roken' },
  play: { en: 'Play', ur: 'Chalayein' },
  prev: { en: 'Previous step', ur: 'Pichla marhala' },
  next: { en: 'Next step', ur: 'Agla marhala' },
  skip: { en: 'Skip to finished city', ur: 'Mukammal shehar dekhein' },
  replay: { en: 'Replay build', ur: 'Dobara banayein' },
  poster: { en: 'Create poster', ur: 'Poster banayein' },
  done: { en: 'Your city is built', ur: 'Aap ka shehar tayyar hai' },
  building: { en: 'Building the city', ur: 'Shehar ban raha hai' },
  layers: { en: 'By layers', ur: 'Layers ke mutabiq' },
  history: { en: 'Real history', ur: 'Asli history' },
  video: { en: 'Save video', ur: 'Video banayein' },
  stop: { en: 'Stop recording', ur: 'Recording rokein' },
  colours: { en: 'Building colours', ur: 'Building ke rang' },
  custom: { en: 'Custom', ur: 'Apni marzi' },
  body: { en: 'Buildings', ur: 'Buildings' },
  rising: { en: 'Being built', ur: 'Banti hui' },
  download: { en: 'Download PNG', ur: 'PNG download karein' },
  notReady: { en: 'The 3D city is not ready yet.', ur: '3D shehar abhi tayyar nahi hai.' }
} as const;

export const schemes: (CityScheme & { id: string; name: string })[] = [
  { id: 'graphite', name: 'Graphite', districts: null, rising: '#f43f5e' },
  { id: 'ocean', name: 'Ocean', districts: ['#0ea5e9', '#0369a1', '#38bdf8', '#075985', '#7dd3fc', '#0284c7'], rising: '#f97316' },
  { id: 'forest', name: 'Forest', districts: ['#16a34a', '#166534', '#4ade80', '#15803d', '#86efac', '#65a30d'], rising: '#f59e0b' },
  { id: 'sunset', name: 'Sunset', districts: ['#f97316', '#ef4444', '#f59e0b', '#ec4899', '#fb7185', '#ea580c'], rising: '#4f46e5' },
  { id: 'candy', name: 'Candy', districts: ['#a78bfa', '#f472b6', '#60a5fa', '#34d399', '#fbbf24', '#f87171'], rising: '#18181b' },
  { id: 'clay', name: 'Clay', districts: ['#c2410c', '#a16207', '#b45309', '#9a3412', '#d97706', '#78350f'], rising: '#0f766e' }
];

function ColourMenu({ scheme, lang, tr, onScheme }: { scheme: CityScheme; lang: Lang; tr: Translate; onScheme(next: CityScheme): void }) {
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    const outside = (event: PointerEvent) => { if (!menu.current?.contains(event.target as Node)) setOpen(false); };
    window.addEventListener('keydown', key);
    window.addEventListener('pointerdown', outside);
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('pointerdown', outside); };
  }, [open]);
  const custom = scheme.districts?.length === 1 ? scheme.districts[0] : '#71717a';
  return <div className="colour-menu" ref={menu}>
    <button type="button" className="icon-button" onClick={() => setOpen(!open)} aria-expanded={open}
      aria-label={tr(text.colours[lang])} title={tr(text.colours[lang])}><Palette size={17} /></button>
    {open && <div className="colour-popover" role="dialog" aria-label={tr(text.colours[lang])}>
      <strong>{tr(text.colours[lang])}</strong>
      <div className="colour-presets">
        {schemes.map(item => <button type="button" key={item.id} onClick={() => onScheme({ districts: item.districts, rising: item.rising })}
          aria-pressed={JSON.stringify(item.districts) === JSON.stringify(scheme.districts) && item.rising === scheme.rising}>
          <span className="swatches">{(item.districts ?? ['#71717a', '#a8a29e', '#52525b', '#d6d3d1']).slice(0, 4).map(color =>
            <i key={color} style={{ background: color }} />)}<i style={{ background: item.rising }} className="rising-dot" /></span>
          {item.name}
        </button>)}
      </div>
      <div className="colour-custom">
        <span>{tr(text.custom[lang])}</span>
        <label><input type="color" value={custom} onChange={event => onScheme({ districts: [event.target.value], rising: scheme.rising })} /> {tr(text.body[lang])}</label>
        <label><input type="color" value={scheme.rising} onChange={event => onScheme({ districts: scheme.districts, rising: event.target.value })} /> {tr(text.rising[lang])}</label>
      </div>
    </div>}
  </div>;
}

export function BuildBar({ stages, state, lang, tr, scheme, recording, onVideo, mode, modeStatus, onMode, onScheme, onToggle, onSeek, onSkip, onReplay, onSpeed, onPoster }: {
  recording: boolean; onVideo?(): void;
  mode: 'layers' | 'history'; modeStatus: string; onMode?(next: 'layers' | 'history'): void;
  stages: Stage[]; state: BuildState; lang: Lang; tr: Translate; scheme: CityScheme; onScheme(next: CityScheme): void;
  onToggle(): void; onSeek(index: number): void; onSkip(): void; onReplay(): void; onSpeed(): void; onPoster(): void;
}) {
  const current = stages[Math.max(0, state.stage)];
  const say = (item: { en: string; ur: string }) => tr(item[lang]);
  return <section className="build-bar" aria-label={say(text.building)}>
    <div className="build-bar-head">
      <strong>{state.done ? say(text.done) : say(text.building)}</strong>
      {!state.done && current && <span>{say(text.step)} {state.stage + 1} {say(text.of)} {stages.length} · {say(current.title)}</span>}
    </div>
    {onMode && <div className="build-mode" role="group" aria-label={say(text.history)}>
      {(['layers', 'history'] as const).map(item => <button type="button" key={item} aria-pressed={mode === item} onClick={() => onMode(item)}>{say(text[item])}</button>)}
      {modeStatus && <span role="status">{tr(modeStatus)}</span>}
    </div>}
    <ol className="build-steps">
      {stages.map((stage, index) => <li key={stage.id}>
        <button type="button" onClick={() => onSeek(index)} title={say(stage.title)} aria-label={say(stage.title)}
          className={state.done || index < state.stage ? 'is-done' : index === state.stage ? 'is-current' : ''}
          style={{ '--step': stage.color } as React.CSSProperties}><i /></button>
      </li>)}
    </ol>
    <div className="build-actions">
      {!state.done && <>
        <button type="button" className="icon-button" onClick={() => onSeek(Math.max(0, state.stage - 1))} aria-label={say(text.prev)} title={say(text.prev)}><SkipBack size={17} /></button>
        <button type="button" className="icon-button play" onClick={onToggle} aria-label={state.playing ? say(text.pause) : say(text.play)}>
          {state.playing ? <Pause size={18} /> : <Play size={18} />}</button>
        <button type="button" className="icon-button" onClick={() => onSeek(Math.min(stages.length - 1, state.stage + 1))} aria-label={say(text.next)} title={say(text.next)}><SkipForward size={17} /></button>
        <button type="button" className="speed" onClick={onSpeed} aria-label="Speed">{state.speed}×</button>
        <button type="button" className="icon-button" onClick={onSkip} aria-label={text.skip.en} title={say(text.skip)}><FastForward size={17} /></button>
      </>}
      <button type="button" className="icon-button" onClick={onReplay} aria-label={say(text.replay)} title={say(text.replay)}><RotateCcw size={17} /></button>
      <ColourMenu scheme={scheme} lang={lang} tr={tr} onScheme={onScheme} />
      {onVideo && <button type="button" className={'button video-button' + (recording ? ' is-recording' : '')} onClick={onVideo} data-action="video">
        {recording ? <Square size={14} /> : <Video size={16} />} {say(recording ? text.stop : text.video)}</button>}
      {state.done && <button type="button" className="button load-button poster-button" onClick={onPoster} data-action="poster"><ImageIcon size={17} /> {say(text.poster)}</button>}
    </div>
  </section>;
}

export function PosterModal({ city, stages, lang, translate, capture, onClose }: {
  city: CityData; stages: Stage[]; lang: Lang; translate(text: string): Promise<string>;
  capture(width: number, height: number): HTMLCanvasElement | null; onClose(): void;
}) {
  const preview = useRef<HTMLDivElement>(null);
  const [poster, setPoster] = useState<HTMLCanvasElement | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const scene = capture(SCENE_WIDTH, SCENE_HEIGHT);
    if (!scene) {
      setError(text.notReady[lang]);
      return;
    }
    let cancelled = false;
    const draw = (words: Map<string, string>) => drawPoster({
      city, scene, stages, lang, languages: languageShare(city.files), stack: city.preview?.stack ?? [],
      t: value => words.get(value) ?? value
    });
    setPoster(draw(new Map()));
    // Draw again once every label is translated.
    const labels = [...new Set([...stages.map(stage => stage.title[lang]), brand.tagline[lang], ...posterLabels(lang)])];
    void Promise.all(labels.map(async label => [label, await translate(label)] as const)).then(pairs => {
      if (!cancelled && pairs.some(([from, to]) => from !== to)) setPoster(draw(new Map(pairs)));
    });
    return () => { cancelled = true; };
  }, [city, stages, lang, capture, translate]);

  useEffect(() => {
    const host = preview.current;
    if (!host || !poster) return;
    poster.className = 'poster-canvas';
    poster.setAttribute('aria-label', 'Poster of ' + city.fullName);
    host.replaceChildren(poster);
  }, [poster, city.fullName]);

  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [onClose]);

  function download() {
    poster?.toBlob(blob => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = city.name + '-' + brand.name.toLowerCase() + '-poster.png';
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    }, 'image/png');
  }

  return createPortal(<div className="poster-backdrop" role="dialog" aria-modal="true" aria-label="Poster" onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="poster-dialog">
      <div className="poster-actions">
        <span>{POSTER_WIDTH} × {POSTER_HEIGHT} PNG</span>
        <button type="button" className="button load-button" onClick={download} disabled={!poster}><Download size={17} /> {text.download[lang]}</button>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button>
      </div>
      {error ? <p className="poster-error" role="alert">{error}</p> : <div className="poster-frame" ref={preview} />}
    </div>
  </div>, document.body);
}

