import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CampaignQueue, loadProgress, saveCompletedRun, type CompletedRun } from '../src/progress.ts';

const run: CompletedRun = {
  accountId: 'test-account', runId: '16add352-b98b-495e-99e6-331699acb499',
  levelId: 'level-01', levelVersion: 1, durationMs: 12500,
};
const progress = { clearedLevelIds: ['level-01'], nextLevelId: 'level-02' };

test('Phaser reads and saves progress with the current bearer token and a stable run ID', async t => {
  const request = t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    assert.equal(new Headers(options.headers).get('Authorization'), 'Bearer test-token');
    if (options.method === 'PUT') {
      assert.equal(url, '/v1/me/runs/' + run.runId);
      assert.deepEqual(JSON.parse(String(options.body)), { levelId: 'level-01', levelVersion: 1, durationMs: 12500 });
    } else {
      assert.equal(url, '/v1/me/progress');
    }
    return Response.json(progress);
  });
  assert.deepEqual(await loadProgress('test-token'), progress);
  assert.deepEqual(await saveCompletedRun('test-token', run), progress);
  assert.deepEqual(await saveCompletedRun('test-token', run), progress);
  assert.equal(request.mock.callCount(), 3);
});

test('pending wins survive reload and are only retried for their owner', () => {
  const data = new Map<string, string>();
  const storage = {
    get length() { return data.size; },
    key: (index: number) => [...data.keys()][index] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  };
  const firstTab = new CampaignQueue(() => storage);
  firstTab.add(run);
  const reloaded = new CampaignQueue(() => storage);
  assert.equal(reloaded.next('another-account'), undefined);
  assert.deepEqual(reloaded.next(run.accountId), run);
  reloaded.remove(run);
  assert.equal(firstTab.next(run.accountId), undefined);
});
