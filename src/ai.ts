import { useCallback, useEffect, useState } from 'react';
import { languages } from './i18n';

/*
 * Browser side of the AI layer. A viewer's own key is kept in this browser only and
 * is sent to this Codestead server (same origin), which calls the provider.
 */

export interface AiSettings { key: string; provider?: string; model?: string; baseUrl?: string; label?: string }
export interface AiConnection { provider: string; label: string; model: string; models: string[] }
export interface AiState {
  source: 'viewer' | 'server' | null;
  label: string | null;
  model: string | null;
}

const STORAGE = 'codestead-ai';

export function loadSettings(): AiSettings | null {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE) ?? 'null') as AiSettings | null;
    return value && typeof value.key === 'string' && value.key ? value : null;
  } catch {
    return null;
  }
}

export function saveSettings(settings: AiSettings | null) {
  try {
    if (settings) localStorage.setItem(STORAGE, JSON.stringify(settings));
    else localStorage.removeItem(STORAGE);
  } catch { /* Private windows can block storage; the key then lasts for this visit only. */ }
  window.dispatchEvent(new Event('codestead-ai-change'));
}

function headers(settings: AiSettings | null) {
  const result: Record<string, string> = { 'content-type': 'application/json' };
  if (!settings) return result;
  result['x-ai-key'] = settings.key;
  if (settings.provider) result['x-ai-provider'] = settings.provider;
  if (settings.model) result['x-ai-model'] = settings.model;
  if (settings.baseUrl) result['x-ai-base-url'] = settings.baseUrl;
  return result;
}

async function post<T>(path: string, settings: AiSettings | null, body: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch('/api/ai/' + path, { method: 'POST', headers: headers(settings), body: JSON.stringify(body), signal });
  const data = await response.json().catch(() => null) as (T & { error?: string }) | null;
  if (!response.ok || !data) throw new Error(data?.error || 'The AI request failed.');
  return data;
}

export function connectAi(settings: AiSettings) {
  return post<AiConnection>('connect', settings, {});
}

/** Language name to give the model. */
export function aiLanguage(code: string) {
  if (code === 'roman-ur') return 'Roman Urdu';
  if (code === 'ur') return 'Urdu (in Urdu script)';
  const label = languages.find(item => item.code === code)?.label ?? 'English';
  return label.includes('·') ? label.split('·').at(-1)!.trim() : label;
}

export function useAi() {
  const [settings, setSettings] = useState(loadSettings);
  const [server, setServer] = useState<{ provider: string | null; model: string | null }>({ provider: null, model: null });

  useEffect(() => {
    const refresh = () => setSettings(loadSettings());
    window.addEventListener('codestead-ai-change', refresh);
    window.addEventListener('storage', refresh);
    void fetch('/api/ai/status').then(response => response.json()).then(data => {
      if (data?.server) setServer({ provider: data.provider, model: data.model });
    }).catch(() => {});
    return () => {
      window.removeEventListener('codestead-ai-change', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);

  const state: AiState = settings
    ? { source: 'viewer', label: settings.label ?? 'Your key', model: settings.model ?? null }
    : server.provider ? { source: 'server', label: server.provider, model: server.model } : { source: null, label: null, model: null };

  const run = useCallback(<T,>(task: string, input: unknown, signal?: AbortSignal) =>
    post<{ provider: string; model: string; result: T }>('run', settings, { task, input }, signal), [settings]);

  return { ready: state.source !== null, state, settings, run };
}
