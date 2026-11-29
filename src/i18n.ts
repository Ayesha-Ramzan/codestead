import { useCallback, useEffect, useRef, useState } from 'react';
import type { Lang } from './analyze';
import { romanUrdu } from './romanUrdu';

// English and Roman Urdu are written by hand. Every other language is translated from
// English on the viewer's device with Chrome's built-in Translator API, so no repository
// text is sent to an outside service.
export const languages = [
  { code: 'en', label: 'English' },
  { code: 'roman-ur', label: 'Roman Urdu' },
  { code: 'ur', label: 'اردو · Urdu' },
  { code: 'hi', label: 'हिन्दी · Hindi' },
  { code: 'pa', label: 'ਪੰਜਾਬੀ · Punjabi' },
  { code: 'bn', label: 'বাংলা · Bengali' },
  { code: 'ta', label: 'தமிழ் · Tamil' },
  { code: 'te', label: 'తెలుగు · Telugu' },
  { code: 'mr', label: 'मराठी · Marathi' },
  { code: 'ar', label: 'العربية · Arabic' },
  { code: 'fa', label: 'فارسی · Persian' },
  { code: 'tr', label: 'Türkçe · Turkish' },
  { code: 'es', label: 'Español · Spanish' },
  { code: 'pt', label: 'Português · Portuguese' },
  { code: 'fr', label: 'Français · French' },
  { code: 'de', label: 'Deutsch · German' },
  { code: 'it', label: 'Italiano · Italian' },
  { code: 'nl', label: 'Nederlands · Dutch' },
  { code: 'pl', label: 'Polski · Polish' },
  { code: 'ru', label: 'Русский · Russian' },
  { code: 'uk', label: 'Українська · Ukrainian' },
  { code: 'sv', label: 'Svenska · Swedish' },
  { code: 'zh', label: '中文 · Chinese' },
  { code: 'ja', label: '日本語 · Japanese' },
  { code: 'ko', label: '한국어 · Korean' },
  { code: 'id', label: 'Bahasa Indonesia' },
  { code: 'ms', label: 'Bahasa Melayu · Malay' },
  { code: 'vi', label: 'Tiếng Việt · Vietnamese' },
  { code: 'th', label: 'ไทย · Thai' },
  { code: 'sw', label: 'Kiswahili · Swahili' }
] as const;

const rtl = new Set(['ur', 'ar', 'fa']);

export function baseLang(code: string): Lang {
  return code === 'roman-ur' ? 'ur' : 'en';
}

export function direction(code: string) {
  return rtl.has(code) ? 'rtl' : 'ltr';
}

export function isLanguage(code: string | null): code is string {
  return languages.some(item => item.code === code);
}

export type TranslatorStatus = 'ready' | 'loading' | 'needs-click' | 'unsupported';

interface BrowserTranslator { translate(text: string): Promise<string> }
interface TranslatorFactory {
  availability(options: { sourceLanguage: string; targetLanguage: string }): Promise<string>;
  create(options: {
    sourceLanguage: string; targetLanguage: string;
    monitor?(monitor: EventTarget): void;
  }): Promise<BrowserTranslator>;
}

export type Translate = (text: string) => string;

export function useTranslator(code: string) {
  const builtIn = code === 'en' || code === 'roman-ur';
  const [status, setStatus] = useState<TranslatorStatus>('ready');
  const [progress, setProgress] = useState(0);
  const [version, setVersion] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const translator = useRef<BrowserTranslator | null>(null);
  const cache = useRef(new Map<string, string>());
  const pending = useRef(new Set<string>());
  const flush = useRef(0);

  useEffect(() => {
    translator.current = null;
    if (builtIn) {
      setStatus('ready');
      return;
    }
    const factory = (globalThis as { Translator?: TranslatorFactory }).Translator;
    if (!factory) {
      setStatus('unsupported');
      return;
    }
    let cancelled = false;
    setStatus('loading');
    setProgress(0);
    void (async () => {
      try {
        const availability = await factory.availability({ sourceLanguage: 'en', targetLanguage: code });
        if (cancelled) return;
        if (availability === 'unavailable') {
          setStatus('unsupported');
          return;
        }
        const created = await factory.create({
          sourceLanguage: 'en', targetLanguage: code,
          monitor(monitor) {
            monitor.addEventListener('downloadprogress', event => {
              if (!cancelled) setProgress((event as Event & { loaded: number }).loaded);
            });
          }
        });
        if (cancelled) return;
        translator.current = created;
        setStatus('ready');
        setVersion(value => value + 1);
      } catch (problem) {
        // Downloading a language pack needs a click from the viewer.
        if (!cancelled) setStatus(problem instanceof DOMException && problem.name === 'NotAllowedError' ? 'needs-click' : 'unsupported');
      }
    })();
    return () => { cancelled = true; };
  }, [code, builtIn, attempt]);

  const refresh = useCallback(() => {
    if (flush.current) return;
    flush.current = window.setTimeout(() => {
      flush.current = 0;
      setVersion(value => value + 1);
    }, 60);
  }, []);

  const tr = useCallback<Translate>(text => {
    if (builtIn || !text) return code === 'roman-ur' ? romanUrdu[text] ?? text : text;
    const key = code + '\u0000' + text;
    const hit = cache.current.get(key);
    if (hit !== undefined) return hit;
    const active = translator.current;
    if (active && !pending.current.has(key)) {
      pending.current.add(key);
      active.translate(text).then(output => cache.current.set(key, output), () => cache.current.set(key, text))
        .finally(() => { pending.current.delete(key); refresh(); });
    }
    return text;
    // version is a dependency so consumers re-render when translations arrive.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, builtIn, version, refresh]);

  const translateNow = useCallback(async (text: string) => {
    if (builtIn || !text || !translator.current) return text;
    const key = code + '\u0000' + text;
    const hit = cache.current.get(key);
    if (hit !== undefined) return hit;
    try {
      const output = await translator.current.translate(text);
      cache.current.set(key, output);
      return output;
    } catch {
      return text;
    }
  }, [code, builtIn]);

  return { tr, translateNow, status, progress, retry: () => setAttempt(value => value + 1) };
}
