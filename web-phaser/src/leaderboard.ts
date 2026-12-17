export type LeaderboardEntry = {
  rank: number;
  accountId: string;
  bestDurationMs: number;
};

export type Leaderboard = {
  levelId: string;
  levelVersion: number;
  entries: LeaderboardEntry[];
};

export class LeaderboardRequestError extends Error {
  constructor(readonly status: number) {
    super(`Leaderboard request failed (${status})`);
  }
}

export async function loadLeaderboard(levelId: string, version: number, limit?: number): Promise<Leaderboard> {
  const query = new URLSearchParams({ version: String(version) });
  if (limit !== undefined) query.set('limit', String(limit));
  const response = await fetch(`/v1/leaderboards/${encodeURIComponent(levelId)}?${query}`, {
    cache: 'no-store',
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new LeaderboardRequestError(response.status);

  const board = await response.json();
  if (board?.levelId !== levelId || board.levelVersion !== version || !Array.isArray(board.entries) ||
      !board.entries.every((entry: LeaderboardEntry | null) =>
        entry && Number.isInteger(entry.rank) && entry.rank > 0 &&
        typeof entry.accountId === 'string' && entry.accountId.length > 0 &&
        Number.isInteger(entry.bestDurationMs) && entry.bestDurationMs >= 0)) {
    throw new Error('Invalid leaderboard response');
  }
  return board;
}
