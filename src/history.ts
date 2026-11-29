import { describeFile, type Stage } from './analyze';
import type { CityFile, History } from './model';

const colors = ['#18181b', '#3f3f46', '#52525b', '#71717a', '#57534e', '#78716c'];

function day(value: string, locale: string) {
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(time) : '';
}

/** Turns sampled commits into build stages: each stage raises the files that first appear in it. */
export function historyStages(history: History, files: CityFile[]): Stage[] {
  const known = new Set(files.map(file => file.path));
  const steps = history.snapshots
    .map(snapshot => ({ snapshot, paths: snapshot.added.filter(path => known.has(path)) }))
    .filter(step => step.paths.length);
  const covered = new Set(steps.flatMap(step => step.paths));
  const rest = files.map(file => file.path).filter(path => !covered.has(path));
  if (rest.length && steps.length) steps.at(-1)!.paths = [...steps.at(-1)!.paths, ...rest];
  return steps.map(({ snapshot, paths }, order) => {
    const date = day(snapshot.date, 'en');
    const by = snapshot.author ? ' — ' + snapshot.author : '';
    const count = paths.length;
    const upTo = 'commit ' + snapshot.index + ' / ' + history.total;
    return {
      id: snapshot.sha, color: colors[order % colors.length], paths,
      title: { en: date || upTo, ur: date || upTo },
      blurb: {
        en: count + (count === 1 ? ' file appears' : ' files appear') + ' by ' + upTo + '. “' + snapshot.message + '”' + by,
        ur: upTo + ' tak ' + count + (count === 1 ? ' file bani.' : ' files banin.') + ' “' + snapshot.message + '”' + by
      }
    };
  });
}

