import assert from 'node:assert/strict';
import { test } from 'node:test';

import { getCurrentAccount, revokeSession, signIn } from '../src/session.ts';

const token = 'A'.repeat(43);
const account = { id: 'test-account-id', username: 'owlet_player' };

test('sign-out deletes only the bearer session and accepts an already invalid token', async t => {
  let status = 204;
  const request = t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    assert.equal(url, '/v1/sessions/current');
    assert.equal(options.method, 'DELETE');
    assert.equal(new Headers(options.headers).get('Authorization'), `Bearer ${token}`);
    return new Response(null, { status });
  });
  await revokeSession(token);
  status = 401;
  await revokeSession(token);
  assert.equal(request.mock.callCount(), 2);
});

test('sign-out reports a failure to reach the revocation endpoint', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }));
  await assert.rejects(revokeSession(token));
});

test('sign-in checks the issued token and returns the server identity', async t => {
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const request = t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    if (url === '/v1/sessions') {
      assert.equal(options.method, 'POST');
      assert.deepEqual(JSON.parse(String(options.body)), {
        username: 'Owlet_Player',
        password: 'local-test-password',
      });
      return Response.json({ token, expiresAt }, { status: 201 });
    }
    assert.equal(url, '/v1/sessions/current');
    assert.equal(new Headers(options.headers).get('Authorization'), `Bearer ${token}`);
    return Response.json(account);
  });

  assert.deepEqual(await signIn('Owlet_Player', 'local-test-password'), {
    token,
    expiresAt: Date.parse(expiresAt),
    account,
  });
  assert.equal(request.mock.callCount(), 2);
});

test('invalid credentials and a rejected bearer token yield no session or account', async t => {
  const request = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 401 }));
  assert.equal(await signIn('owlet_player', 'wrong-password'), null);
  assert.equal(request.mock.callCount(), 1);
  assert.equal(await getCurrentAccount(token), null);
});

test('an already expired token is rejected before requesting account data', async t => {
  const request = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ token, expiresAt: '2020-01-01T00:00:00Z' }, { status: 201 }));

  assert.equal(await signIn('owlet_player', 'local-test-password'), null);
  assert.equal(request.mock.callCount(), 1);
});
