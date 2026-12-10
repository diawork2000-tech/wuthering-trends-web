import test from 'node:test';
import assert from 'node:assert/strict';
import { patExpiry } from '../src/lib/github.js';

const withFetch = async (impl, run) => {
  const original = globalThis.fetch;
  const pat = process.env.GITHUB_PAT;
  globalThis.fetch = impl;
  process.env.GITHUB_PAT = 'dummy';
  try {
    return await run();
  } finally {
    globalThis.fetch = original;
    if (pat === undefined) delete process.env.GITHUB_PAT;
    else process.env.GITHUB_PAT = pat;
  }
};

test('期限つきの鍵は GitHub が返した期限をそのまま返す', async () => {
  const headers = { 'github-authentication-token-expiration': '2027-01-31 00:00:00 UTC' };
  assert.equal(await withFetch(async () => new Response('{}', { headers }), patExpiry), '2027-01-31 00:00:00 UTC');
});

test('期限の記載が無い鍵は none', async () => {
  assert.equal(await withFetch(async () => new Response('{}'), patExpiry), 'none');
});

test('鍵が無効・通信失敗のときは null（例外を投げない）', async () => {
  assert.equal(await withFetch(async () => new Response('{}', { status: 401 }), patExpiry), null);
  assert.equal(await withFetch(async () => { throw new Error('offline'); }, patExpiry), null);
});
