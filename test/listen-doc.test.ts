/**
 * The practice listener's pieces going to the team's Google Doc through ShopTalk (docs/listen-to-doc.gs).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import { app, type Env } from '../src/worker/index';

const JOIN = 'Carrot-Hive-42';
const PIN = '7319';
const DOC_URL = 'https://script.google.test/macros/s/abc/exec';
const DOC_TOKEN = 'doc-token-0123456789';
let proxy: Awaited<ReturnType<typeof getPlatformProxy<Env>>>;
let base: Env;

beforeAll(async () => {
  proxy = await getPlatformProxy<Env>({ persist: false, remoteBindings: false });
  base = { ...proxy.env, JOIN_CODE: JOIN, MENTOR_PIN: PIN };
  for (const f of readdirSync('migrations').sort()) {
    const sql = readFileSync(`migrations/${f}`, 'utf8').replace(/--.*$/gm, '');
    const statements = sql.split(';').map((s) => s.trim()).filter(Boolean);
    await base.DB.batch(statements.map((s) => base.DB.prepare(s)));
  }
}, 30_000);
afterAll(() => proxy?.dispose());
afterEach(() => vi.restoreAllMocks());

function phone(env: Env, ip: string) {
  let cookie = '';
  return async (path: string, body?: unknown) => {
    const res = await app.request(
      path,
      { method: body === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip, ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) },
      env,
    );
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, body: (await res.json()) as Record<string, any> };
  };
}

async function mentor(env: Env, ip: string) {
  const p = phone(env, ip);
  await p('/api/join', { code: JOIN });
  await p('/api/mentor', { pin: PIN });
  return p;
}

const piece = { startedAt: '2026-12-22T23:40:00.000Z', endedAt: '2026-12-22T23:42:00.000Z', text: 'We tried the intake at half power.' };
const realFetch = globalThis.fetch;

describe('listener to the team Google Doc', () => {
  it('is off until both secrets are set, and says so', async () => {
    const m = await mentor(base, '10.1.0.1');
    expect((await m('/api/admin/listen/doc')).body).toMatchObject({ ok: true, on: false });
    expect((await m('/api/admin/listen/pieces', piece)).status).toBe(503);
  });

  it('is for mentors only', async () => {
    const env = { ...base, LISTEN_DOC_URL: DOC_URL, LISTEN_DOC_TOKEN: DOC_TOKEN };
    const p = phone(env, '10.1.0.2');
    await p('/api/join', { code: JOIN });
    expect((await p('/api/admin/listen/pieces', piece)).status).toBe(403);
  });

  it('sends the piece with the token, which the device never sees', async () => {
    const env = { ...base, LISTEN_DOC_URL: DOC_URL, LISTEN_DOC_TOKEN: DOC_TOKEN };
    const sent: unknown[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      if (String(url) !== DOC_URL) return realFetch(url, init);
      sent.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ ok: true }), { headers: { 'content-type': 'application/json' } });
    });
    const m = await mentor(env, '10.1.0.3');
    expect((await m('/api/admin/listen/doc')).body).toEqual({ ok: true, on: true });
    const r = await m('/api/admin/listen/pieces', piece);
    expect(r).toEqual({ status: 200, body: { ok: true } });
    expect(sent).toEqual([{ token: DOC_TOKEN, ...piece }]);
    expect(JSON.stringify(r.body)).not.toContain(DOC_TOKEN);
  });

  it('reports the script refusing, or not answering, so the piece waits', async () => {
    const env = { ...base, LISTEN_DOC_URL: DOC_URL, LISTEN_DOC_TOKEN: DOC_TOKEN };
    const m = await mentor(env, '10.1.0.4');
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) =>
      String(url) === DOC_URL ? new Response(JSON.stringify({ ok: false, error: 'wrong token' })) : realFetch(url, init),
    );
    expect(await m('/api/admin/listen/pieces', piece)).toMatchObject({ status: 502, body: { error: 'The Google Doc script said: wrong token' } });
    vi.restoreAllMocks();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => (String(url) === DOC_URL ? Promise.reject(new Error('offline')) : realFetch(url, init)));
    expect((await m('/api/admin/listen/pieces', piece)).status).toBe(502);
  });

  it('turns away an empty or malformed piece', async () => {
    const env = { ...base, LISTEN_DOC_URL: DOC_URL, LISTEN_DOC_TOKEN: DOC_TOKEN };
    const m = await mentor(env, '10.1.0.5');
    expect((await m('/api/admin/listen/pieces', { ...piece, text: '   ' })).status).toBe(400);
    expect((await m('/api/admin/listen/pieces', { ...piece, startedAt: 'yesterday' })).status).toBe(400);
  });
});
