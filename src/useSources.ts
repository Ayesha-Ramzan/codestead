import { useCallback, useEffect, useRef, useState } from 'react';
import type { CityData, RepositoryReadme } from './model';
import type { RepoReader } from './ProjectReview';

export interface SourceEntry { text?: string; partial?: boolean; error?: string }

// Reads repository files once per revision and shares them between the hover peek,
// the building facade, the file panel, the Code tab and the AI features.
export function useSources(city: CityData, request: RepoReader) {
  const revision = city.fullName + '@' + city.sha;
  const [state, setState] = useState<{ revision: string; entries: Record<string, SourceEntry> }>({ revision, entries: {} });
  const promises = useRef(new Map<string, Promise<SourceEntry>>());
  const current = useRef(revision);
  current.current = revision;

  useEffect(() => {
    promises.current.clear();
    setState({ revision, entries: {} });
  }, [revision]);

  const read = useCallback((path: string): Promise<SourceEntry> => {
    if (!city.sha || !path || !city.files.some(file => file.path === path)) return Promise.resolve({ error: 'Unavailable.' });
    const existing = promises.current.get(path);
    if (existing) return existing;
    const owner = revision;
    const pending = request<RepositoryReadme>(city.fullName, AbortSignal.timeout(20_000), { rev: city.sha, sourceFile: path })
      .then(data => ({ text: data.text, partial: data.partial }) as SourceEntry, problem => {
        promises.current.delete(path);
        return { error: problem instanceof Error ? problem.message : 'This file could not be read.' } as SourceEntry;
      })
      .then(entry => {
        if (current.current === owner) {
          setState(previous => previous.revision === owner ? { revision: owner, entries: { ...previous.entries, [path]: entry } } : previous);
        }
        return entry;
      });
    promises.current.set(path, pending);
    return pending;
  }, [city.fullName, city.sha, city.files, revision, request]);

  const load = useCallback((path: string) => { void read(path); }, [read]);

  return { entries: state.revision === revision ? state.entries : {}, load, read, available: Boolean(city.sha) };
}
