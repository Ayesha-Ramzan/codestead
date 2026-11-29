import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, X } from 'lucide-react';
import { brand } from './analyze';
import type { Translate } from './i18n';

export function badgeMarkdown(origin: string, repo: string) {
  const link = origin + '/' + repo;
  const image = 'https://img.shields.io/badge/' + brand.name + '-View_as_a_city-f43f5e?labelColor=18181b';
  return '[![View ' + repo + ' as a city](' + image + ')](' + link + ')';
}

export function BadgeDialog({ repo, tr, onClose }: { repo: string; tr: Translate; onClose(): void }) {
  const [copied, setCopied] = useState('');
  const origin = window.location.origin;
  const local = /^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname);
  const items = [
    { id: 'badge', label: 'README badge (Markdown)', value: badgeMarkdown(origin, repo) },
    { id: 'link', label: 'Short link', value: origin + '/' + repo }
  ];

  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [onClose]);

  async function copy(id: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(id);
    } catch {
      setCopied('');
    }
  }

  return createPortal(<div className="dialog-backdrop" role="dialog" aria-modal="true" aria-labelledby="badge-title" onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="dialog">
      <header>
        <h2 id="badge-title">{tr('Share this city')}</h2>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Close" autoFocus><X size={18} /></button>
      </header>
      <p className="dialog-lead">{tr('Add this badge to a README so anyone can open the repository as a city.')}</p>
      {items.map(item => <label className="field" key={item.id}>
        <span>{tr(item.label)}</span>
        <div className="copy-row">
          <input readOnly value={item.value} onFocus={event => event.currentTarget.select()} />
          <button type="button" className="button" onClick={() => void copy(item.id, item.value)}>{copied === item.id ? <Check size={15} /> : <Copy size={15} />} {tr(copied === item.id ? 'Copied' : 'Copy')}</button>
        </div>
      </label>)}
      {local && <p className="ai-error">{tr('These links point to your own computer. Deploy Codestead first, then copy them from the public site.')}</p>}
    </div>
  </div>, document.body);
}
