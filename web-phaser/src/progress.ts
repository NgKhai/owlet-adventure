export const campaignLevels = ['level-01', 'level-02', 'level-03', 'level-04', 'level-05'];

export type CampaignProgress = { clearedLevelIds: string[]; nextLevelId: string | null };
export type CompletedRun = {
  accountId: string;
  runId: string;
  levelId: string;
  levelVersion: number;
  durationMs: number;
};

export class ProgressRequestError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`Progress request failed (${status})`);
    this.status = status;
  }
}

async function requestProgress(path: string, token: string, body?: object): Promise<CampaignProgress> {
  const headers = new Headers({ Authorization: `Bearer ${token}` });
  if (body) headers.set('Content-Type', 'application/json');
  const response = await fetch(path, {
    method: body ? 'PUT' : 'GET',
    headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new ProgressRequestError(response.status);
  const progress = await response.json();
  if (!Array.isArray(progress?.clearedLevelIds) ||
      !progress.clearedLevelIds.every((id: unknown) => typeof id === 'string') ||
      (progress.nextLevelId !== null && typeof progress.nextLevelId !== 'string')) {
    throw new Error('Invalid campaign progress response');
  }
  return progress;
}

export function loadProgress(token: string): Promise<CampaignProgress> {
  return requestProgress('/v1/me/progress', token);
}

export function saveCompletedRun(token: string, { runId, levelId, levelVersion, durationMs }: CompletedRun): Promise<CampaignProgress> {
  return requestProgress(`/v1/me/runs/${runId}`, token, { levelId, levelVersion, durationMs });
}

type StoredRun = { run: CompletedRun; queuedAt: number };
type RunStorage = Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'>;

export class CampaignQueue {
  private readonly inMemory = new Map<string, StoredRun>();
  private readonly acknowledged = new Set<string>();
  private readonly storage: () => RunStorage;

  constructor(storage: () => RunStorage) {
    this.storage = storage;
  }

  add(run: CompletedRun): void {
    const key = this.key(run);
    const entry = { run, queuedAt: Date.now() };
    try {
      this.storage().setItem(key, JSON.stringify(entry));
    } catch {
      this.inMemory.set(key, entry);
    }
  }

  next(accountId: string): CompletedRun | undefined {
    const pending = [...this.inMemory.values()].filter(entry => entry.run.accountId === accountId);
    try {
      const storage = this.storage();
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (!key?.startsWith(`owlet.run.${accountId}.`) || this.acknowledged.has(key)) continue;
        try {
          const entry: StoredRun | null = JSON.parse(storage.getItem(key) ?? 'null');
          if (entry?.run?.accountId === accountId && this.key(entry.run) === key &&
              /^[0-9a-f-]{36}$/i.test(entry.run.runId) && campaignLevels.includes(entry.run.levelId) &&
              entry.run.levelVersion === 1 && Number.isSafeInteger(entry.run.durationMs) && entry.run.durationMs >= 0 &&
              Number.isFinite(entry.queuedAt)) pending.push(entry);
        } catch {
          // A corrupted entry does not block other runs.
        }
      }
    } catch {
      // Storage can be unavailable in private browsing.
    }
    return pending.sort((a, b) => a.queuedAt - b.queuedAt)[0]?.run;
  }

  remove(run: CompletedRun): void {
    const key = this.key(run);
    this.inMemory.delete(key);
    try {
      this.storage().removeItem(key);
    } catch {
      this.acknowledged.add(key);
    }
  }

  private key(run: CompletedRun): string {
    return `owlet.run.${run.accountId}.${run.runId}`;
  }
}
