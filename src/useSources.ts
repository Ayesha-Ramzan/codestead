import { useCallback, useEffect, useRef, useState } from 'react';
import type { CityData, RepositoryReadme } from './model';
import type { RepoReader } from './ProjectReview';

export interface SourceEntry { text?: string; partial?: boolean; error?: string }

// Reads repository files once per revision and shares them between the hover peek,
// the building facade, the file panel and the Code tab.
export function useSources(city: CityData, request: RepoReader) {
  const revision = city.fullName + '@' + city.sha;
  const [state, setState] = useState<{ revision: string; entries: Record<string, SourceEntry> }>({ revision, entries: {} });
  const inflight = useRef(new Set<string>());
  const current = useRef(revision);
  current.current = revision;

  useEffect(() => {
    inflight.current.clear();
    setState({ revision, entries: {} });
  }, [revision]);

  const load = useCallback((path: string) => {
    if (!city.sha || !path || inflight.current.has(path)) return;
    if (!city.files.some(file => file.path === path)) return;
    inflight.current.add(path);
    const owner = revision;
    void request<RepositoryReadme>(city.fullName, AbortSignal.timeout(20_000), { rev: city.sha, sourceFile: path })
      .then(data => ({ text: data.text, partial: data.partial }), problem => {
        inflight.current.delete(path);
        return { error: problem instanceof Error ? problem.message : 'This file could not be read.' };
      })
      .then(entry => {
        if (current.current !== owner) return;
        setState(previous => previous.revision === owner
          ? { revision: owner, entries: { ...previous.entries, [path]: entry } } : previous);
      });
  }, [city.fullName, city.sha, city.files, revision, request]);

  return { entries: state.revision === revision ? state.entries : {}, load, available: Boolean(city.sha) };
}
