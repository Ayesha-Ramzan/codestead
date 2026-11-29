import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildStages, readmeFacts, summarize } from '../src/analyze';
import { readSharedView, repoFromPath, shareUrl } from '../src/explorer';
import { historyStages } from '../src/history';
import { demo } from '../src/layout';
import { repoFromInput } from '../src/model';

test('repository input accepts links and shorthand only', () => {
  assert.deepEqual(repoFromInput('https://github.com/a-b/c.git'), { owner: 'a-b', repo: 'c' });
  assert.deepEqual(repoFromInput('a/b'), { owner: 'a', repo: 'b' });
  for (const bad of ['', 'not a repo', 'a/..', 'https://evil.example/a/b']) assert.equal(repoFromInput(bad), null, bad);
});

test('URL trick opens /owner/repo and ignores app paths', () => {
  assert.equal(repoFromPath('/facebook/react'), 'facebook/react');
  assert.equal(repoFromPath('/github.com/facebook/react/tree/main'), 'facebook/react');
  for (const path of ['/', '/assets/index.js', '/api/repo', '/src/main.tsx', '/favicon.ico/x', '/only']) assert.equal(repoFromPath(path), null, path);
  assert.equal(readSharedView(new URL('http://x.test/a/b')).repo, 'a/b');
  const shared = new URL(shareUrl('http://x.test/a/b', { ...demo, fullName: 'c/d', sha: 'f'.repeat(40) }, null, null));
  assert.equal(shared.pathname, '/');
  assert.equal(shared.searchParams.get('repo'), 'c/d');
});

test('build stages place every file exactly once', () => {
  const paths = buildStages(demo.files).flatMap(stage => stage.paths);
  assert.equal(paths.length, demo.files.length);
  assert.equal(new Set(paths).size, demo.files.length);
});

test('history stages skip empty samples and still cover every file', () => {
  const files = [{ path: 'a.js', size: 1 }, { path: 'b.js', size: 2 }, { path: 'c.js', size: 3 }];
  const snapshot = (index: number, added: string[]) => ({ sha: 's' + index, index, added, date: '2020-01-0' + index + 'T00:00:00Z', message: 'm', author: 'x' });
  const stages = historyStages({ total: 3, snapshots: [snapshot(1, []), snapshot(2, ['a.js', 'gone.js']), snapshot(3, ['b.js'])] }, files);
  assert.equal(stages.length, 2);
  assert.deepEqual(stages.flatMap(stage => stage.paths).sort(), ['a.js', 'b.js', 'c.js']);
});

test('README links are not reported as features', () => {
  const facts = readmeFacts('# App\n\nA long enough introduction paragraph for this small application.\n\n## Related\n- other-tool: another project\n');
  assert.deepEqual(facts.features, []);
  const summary = summarize(demo, '## Features\n- Save your tasks offline\n', {});
  assert.deepEqual(summary.readmeFeatures, ['Save your tasks offline']);
});
