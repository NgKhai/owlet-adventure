export type CurrentAccount = { id: string; username: string };
export type PlayerSession = { token: string; expiresAt: number; account: CurrentAccount };

export async function revokeSession(token: string): Promise<void> {
  const response = await fetch('/v1/sessions/current', {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10000),
  });
  if (response.status !== 204 && response.status !== 401) throw new Error('Could not revoke session');
}

export async function getCurrentAccount(token: string, signal = AbortSignal.timeout(10000)): Promise<CurrentAccount | null> {
  const response = await fetch('/v1/sessions/current', {
    headers: { Authorization: `Bearer ${token}` },
    signal,
  });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error('Could not verify session');
  const account = await response.json();
  if (typeof account?.id !== 'string' || typeof account.username !== 'string') {
    throw new Error('Invalid account response');
  }
  return account;
}

export async function signIn(username: string, password: string, signal = AbortSignal.timeout(10000)): Promise<PlayerSession | null> {
  const response = await fetch('/v1/sessions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
    signal,
  });
  if (response.status === 401) return null;
  if (response.status !== 201) throw new Error('Could not sign in');
  const issued = await response.json();
  const expiresAt = typeof issued?.expiresAt === 'string' ? Date.parse(issued.expiresAt) : NaN;
  if (!Number.isFinite(expiresAt) || typeof issued?.token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(issued.token)) {
    throw new Error('Invalid session response');
  }
  if (expiresAt <= Date.now()) return null;
  const account = await getCurrentAccount(issued.token, signal);
  return account && expiresAt > Date.now() ? { token: issued.token, expiresAt, account } : null;
}
