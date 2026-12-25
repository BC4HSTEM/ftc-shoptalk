/**
 * Alumni: the field rules (src/shared/alumni.ts), then the routes against a local in-memory D1 with all migrations.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import { app, type Env } from '../src/worker/index';
import { ItemSchema, PinSchema, sortItems, StartSchema, yearsText, type AlumniItem } from '../src/shared/alumni';

describe('alumni rules', () => {
  it('PINs are 6 to 12 digits they choose', () => {
    expect(PinSchema.safeParse('123456').success).toBe(true);
    expect(PinSchema.safeParse('123456789012').success).toBe(true);
    expect(PinSchema.safeParse('12345').success).toBe(false);
    expect(PinSchema.safeParse('12345a').success).toBe(false);
  });
  it('takes several of each kind, with https links only and years in order', () => {
    expect(ItemSchema.safeParse({ kind: 'school', title: 'Mechanical engineering', place: 'WVU', startYear: 2023, endYear: 2027 }).success).toBe(true);
    expect(ItemSchema.safeParse({ kind: 'work', title: 'Intern', url: 'javascript:alert(1)' }).success).toBe(false);
    expect(ItemSchema.safeParse({ kind: 'work', title: 'Intern', url: 'https://example.com/me' }).success).toBe(true);
    expect(ItemSchema.safeParse({ kind: 'hobby', title: 'Climbing', startYear: 2025, endYear: 2024 }).success).toBe(false);
    expect(ItemSchema.safeParse({ kind: 'pets', title: 'Dog' }).success).toBe(false);
    expect(StartSchema.safeParse({ code: 'x', name: 'A', pin: '123456' }).success).toBe(false);
  });
  it('writes years plainly and lists current things first', () => {
    expect(yearsText({ startYear: 2021, endYear: 2025 })).toBe('2021–2025');
    expect(yearsText({ startYear: 2024, endYear: null })).toBe('2024–now');
    expect(yearsText({ startYear: null, endYear: null })).toBe('');
    const item = (id: number, kind: AlumniItem['kind'], startYear: number | null, endYear: number | null): AlumniItem => ({ id, kind, title: `t${id}`, place: null, startYear, endYear, detail: null, url: null });
    expect(sortItems([item(1, 'hobby', null, null), item(2, 'school', 2019, 2023), item(3, 'school', 2023, null)]).map((i) => i.id)).toEqual([3, 2, 1]);
  });
});

// ---------------------------------------------------------------- the routes

const JOIN = 'Carrot-Hive-42';
const PIN = '7319';
const ALUMNI = 'Garrett-Grads-26';
let proxy: Awaited<ReturnType<typeof getPlatformProxy<Env>>>;
let env: Env;

beforeAll(async () => {
  proxy = await getPlatformProxy<Env>({ persist: false, remoteBindings: false });
  env = { ...proxy.env, JOIN_CODE: JOIN, MENTOR_PIN: PIN, ALUMNI_CODE: ALUMNI, INGEST_TOKEN: 'x'.repeat(32) };
  for (const f of readdirSync('migrations').sort()) {
    const sql = readFileSync(`migrations/${f}`, 'utf8').replace(/--.*$/gm, '');
    await env.DB.batch(sql.split(';').map((s) => s.trim()).filter(Boolean).map((s) => env.DB.prepare(s)));
  }
}, 30_000);
afterAll(() => proxy?.dispose());

function browser(ip: string) {
  const jar = new Map<string, string>();
  return async (path: string, init: { method?: string; body?: unknown; raw?: Uint8Array; type?: string } = {}) => {
    const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await app.request(
      path,
      {
        method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
        headers: { 'content-type': init.type ?? 'application/json', 'cf-connecting-ip': ip, ...(cookie ? { cookie } : {}) },
        body: init.raw ? (init.raw as unknown as BodyInit) : init.body === undefined ? undefined : JSON.stringify(init.body),
      },
      env,
    );
    for (const set of res.headers.getSetCookie()) {
      const [pair] = set.split(';');
      const [k, v] = pair.split('=');
      if (v) jar.set(k, v);
      else jar.delete(k);
    }
    const type = res.headers.get('content-type') ?? '';
    return { status: res.status, type, body: (type.includes('json') ? await res.json() : {}) as Record<string, any> };
  };
}

describe('alumni routes', () => {
  it('an alumnus adds themselves with the code, lists several of each, and comes back with their own PIN', async () => {
    const a = browser('10.2.0.1');
    expect((await a('/api/alumni/me')).body).toEqual({ ok: true, codeSet: true, person: null });
    expect((await a('/api/alumni/start', { body: { code: 'nope', name: 'Maya R', pin: '246810' } })).status).toBe(401);
    expect((await a('/api/alumni/start', { body: { code: ALUMNI, name: 'Maya R', pin: '123' } })).status).toBe(400);
    const made = await a('/api/alumni/start', { body: { code: ALUMNI.toLowerCase(), name: 'Maya R', gradYear: 2022, pin: '246810' } });
    expect(made.status).toBe(201);
    expect(made.body.person).toMatchObject({ name: 'Maya R', gradYear: 2022, status: 'pending', items: [] });

    // Not a team sign-in: the team's pages stay shut.
    expect((await a('/api/roster')).status).toBe(401);

    await a('/api/alumni/me', { method: 'PATCH', body: { teamYears: '2018-2022', teamRoles: 'Drive coach, CAD', message: 'Keep a notebook!' } });
    // Seasons (any order in, newest first out), FLL years; all optional, and a patch without seasons keeps them.
    expect((await a('/api/alumni/me', { method: 'PATCH', body: { seasons: ['2019-2020', '2021-2022', '2020-2021'], fllYears: '2014-2017' } })).body.person)
      .toMatchObject({ seasons: ['2021-2022', '2020-2021', '2019-2020'], fllYears: '2014-2017' });
    expect((await a('/api/alumni/me', { method: 'PATCH', body: { message: 'Keep a notebook! Really.' } })).body.person.seasons).toHaveLength(3);
    expect((await a('/api/alumni/me', { method: 'PATCH', body: { seasons: ['1999-2000'] } })).status).toBe(400);
    expect((await a('/api/alumni/me', { method: 'PATCH', body: { seasons: [], fllYears: '' } })).body.person).toMatchObject({ seasons: [], fllYears: null });
    await a('/api/alumni/me', { method: 'PATCH', body: { seasons: ['2018-2019'], message: 'Keep a notebook!' } });
    for (const item of [
      { kind: 'school', title: 'Mechanical engineering', place: 'WVU', startYear: 2022, endYear: 2026 },
      { kind: 'school', title: 'Robotics MS', place: 'CMU', startYear: 2026 },
      { kind: 'work', title: 'Co-op', place: 'NASA IV&V', startYear: 2024, endYear: 2024 },
      { kind: 'hobby', title: 'Rock climbing' },
      { kind: 'hobby', title: 'FTC volunteer', url: 'https://example.org' },
    ]) {
      expect((await a('/api/alumni/me/items', { body: item })).status).toBe(201);
    }
    const mine = (await a('/api/alumni/me')).body.person;
    expect(mine.items.map((i: any) => `${i.kind}:${i.place ?? i.title}`)).toEqual(['school:CMU', 'school:WVU', 'work:NASA IV&V', 'hobby:Rock climbing', 'hobby:FTC volunteer']);
    const climb = mine.items.find((i: any) => i.title === 'Rock climbing');
    expect((await a(`/api/alumni/me/items/${climb.id}`, { method: 'PATCH', body: { place: 'Coopers Rock' } })).body.person.items.find((i: any) => i.id === climb.id).place).toBe('Coopers Rock');
    expect((await a(`/api/alumni/me/items/${climb.id}`, { method: 'PATCH', body: { startYear: 2030, endYear: 2029 } })).status).toBe(400);

    // Another browser can't touch Maya's items.
    const other = browser('10.2.0.2');
    await other('/api/alumni/start', { body: { code: ALUMNI, name: 'Leo', pin: '135791' } });
    expect((await other(`/api/alumni/me/items/${climb.id}`, { method: 'DELETE' })).status).toBe(404);
    expect((await other('/api/alumni/start', { body: { code: ALUMNI, name: 'maya r', pin: '111111' } })).status).toBe(409);

    // Sign out, back in with the PIN they chose, then change it.
    await a('/api/alumni/signout', { method: 'POST' });
    expect((await a('/api/alumni/me')).body.person).toBeNull();
    expect((await a('/api/alumni/signin', { body: { name: 'Maya R', pin: '000000' } })).status).toBe(401);
    expect((await a('/api/alumni/signin', { body: { name: 'Nobody', pin: '246810' } })).body.error).toBe('That name and PIN don’t match.');
    expect((await a('/api/alumni/signin', { body: { name: 'maya r', pin: '246810' } })).status).toBe(200);
    expect((await a('/api/alumni/me/pin', { body: { current: '000000', next: '97531864' } })).status).toBe(401);
    expect((await a('/api/alumni/me/pin', { body: { current: '246810', next: '97531864' } })).status).toBe(200);
    await a('/api/alumni/signout', { method: 'POST' });
    expect((await a('/api/alumni/signin', { body: { name: 'Maya R', pin: '97531864' } })).status).toBe(200);
  });

  it('the team sees an alumnus only after a mentor shows them; mentors can reset a PIN and remove things', async () => {
    const m = browser('10.2.0.9');
    await m('/api/join', { body: { code: JOIN } });
    const student = browser('10.2.0.10');
    expect((await student('/api/alumni/board')).status).toBe(401);
    await student('/api/join', { body: { code: JOIN } });
    expect((await student('/api/alumni/board')).body.people).toEqual([]);
    expect((await student('/api/admin/alumni')).status).toBe(403);

    await m('/api/mentor', { body: { pin: PIN } });
    const all = (await m('/api/admin/alumni')).body.people;
    const maya = all.find((p: any) => p.name === 'Maya R');
    expect(maya.status).toBe('pending');
    await m(`/api/admin/alumni/${maya.id}`, { method: 'PATCH', body: { status: 'shown' } });
    const board = (await student('/api/alumni/board')).body.people;
    expect(board.map((p: any) => p.name)).toEqual(['Maya R']);
    expect(board[0].items).toHaveLength(5);

    // A forgotten PIN: the mentor reads a new one once, and Maya's browsers sign out.
    const reset = (await m(`/api/admin/alumni/${maya.id}/pin`, { body: {} })).body.pin;
    expect(reset).toMatch(/^\d{6}$/);
    const a = browser('10.2.0.11');
    expect((await a('/api/alumni/signin', { body: { name: 'Maya R', pin: '97531864' } })).status).toBe(401);
    expect((await a('/api/alumni/signin', { body: { name: 'Maya R', pin: reset } })).status).toBe(200);
    expect((await a('/api/alumni/board')).body).toMatchObject({ meId: maya.id, mine: { id: maya.id, status: 'shown' } });

    const item = board[0].items[0];
    expect((await m(`/api/admin/alumni/items/${item.id}`, { method: 'DELETE' })).status).toBe(200);
    await m(`/api/admin/alumni/${maya.id}`, { method: 'PATCH', body: { status: 'hidden' } });
    expect((await student('/api/alumni/board')).body.people).toEqual([]);
    expect((await m(`/api/admin/alumni/${maya.id}`, { method: 'DELETE' })).status).toBe(200);
    expect((await a('/api/alumni/me')).body.person).toBeNull();
  });

  it('a picture can be added and changed, and the team sees it only after a mentor approves it', async () => {
    const jpeg = (fill: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(60).fill(fill)]);
    const put = (who: ReturnType<typeof browser>, bytes: Uint8Array, type = 'image/jpeg') => who('/api/alumni/me/photo', { method: 'PUT', raw: bytes, type });

    const a = browser('10.2.0.60');
    await a('/api/alumni/start', { body: { code: ALUMNI, name: 'Pia', pin: '864209' } });
    expect((await put(a, new TextEncoder().encode('<svg onload=alert(1)>'), 'image/svg+xml')).status).toBe(415);
    expect((await put(a, new TextEncoder().encode('not really a jpeg at all'))).status).toBe(415);
    const first = await put(a, jpeg(1));
    expect(first.status).toBe(200);
    // Before a mentor shows it, Pia's own entry comes back with the board, for her alone.
    const own0 = (await a('/api/alumni/board')).body;
    expect(own0.people.some((p: any) => p.name === 'Pia')).toBe(false);
    expect(own0.mine).toMatchObject({ name: 'Pia', status: 'pending', photoOk: false, photo: expect.any(String) });
    expect(first.body.person).toMatchObject({ photoOk: false, photo: expect.stringMatching(/^\/api\/alumni\/photo\/\d+\?v=/) });
    const id = first.body.person.id;
    const own = await a(first.body.person.photo);
    expect(own.status).toBe(200);
    expect(own.type).toBe('image/jpeg');

    const m = browser('10.2.0.61');
    await m('/api/join', { body: { code: JOIN } });
    await m('/api/mentor', { body: { pin: PIN } });
    const student = browser('10.2.0.62');
    await student('/api/join', { body: { code: JOIN } });
    expect((await browser('10.2.0.63')(`/api/alumni/photo/${id}`)).status).toBe(401);

    await m(`/api/admin/alumni/${id}`, { method: 'PATCH', body: { status: 'shown' } });
    expect((await student('/api/alumni/board')).body.people.find((p: any) => p.id === id).photo).toBeNull();
    expect((await student(`/api/alumni/photo/${id}`)).status).toBe(404);
    expect((await m(`/api/alumni/photo/${id}`)).status).toBe(200);

    await m(`/api/admin/alumni/${id}/photo`, { method: 'PATCH', body: { ok: true } });
    const seen = (await student('/api/alumni/board')).body.people.find((p: any) => p.id === id).photo;
    expect((await student(seen)).status).toBe(200);

    // Changing it makes a new URL and sends it back to the mentor.
    const second = await put(a, jpeg(2));
    expect(second.body.person.photo).not.toBe(first.body.person.photo);
    expect(second.body.person.photoOk).toBe(false);
    expect((await student(`/api/alumni/photo/${id}`)).status).toBe(404);

    expect((await a('/api/alumni/me/photo', { method: 'DELETE' })).body.person.photo).toBeNull();
    expect((await a(`/api/alumni/photo/${id}`)).status).toBe(404);
  });

  it('emails the team (through its Apps Script) when a new entry or picture waits for a mentor', async () => {
    const calls: { url: string; body: any }[] = [];
    const real = globalThis.fetch;
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: any, init?: any) => {
      const url = String(input?.url ?? input);
      if (url.startsWith('https://script.example/')) {
        calls.push({ url, body: JSON.parse(init.body) });
        return new Response('{"ok":true}');
      }
      return real(input, init);
    });
    try {
      const x = browser('10.2.0.70');
      await x('/api/alumni/start', { body: { code: ALUMNI, name: 'Quiet', pin: '102938' } });
      expect(calls).toEqual([]); // off until both secrets are set

      env.ALUMNI_NOTIFY_URL = 'https://script.example/exec';
      env.ALUMNI_NOTIFY_TOKEN = 't'.repeat(32);
      const y = browser('10.2.0.71');
      await y('/api/alumni/start', { body: { code: ALUMNI, name: 'Ravi', pin: '564738' } });
      await y('/api/alumni/me/photo', { method: 'PUT', raw: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(40).fill(3)]), type: 'image/jpeg' });
      await y('/api/alumni/me', { method: 'PATCH', body: { message: 'Hi!' } }); // an edit needs no approval: no email
      await new Promise((r) => setTimeout(r, 20));
      expect(calls.map((c) => c.body)).toEqual([
        { token: 't'.repeat(32), event: 'entry', name: 'Ravi', link: 'http://localhost/admin/alumni' },
        { token: 't'.repeat(32), event: 'picture', name: 'Ravi', link: 'http://localhost/admin/alumni' },
      ]);
    } finally {
      spy.mockRestore();
      delete env.ALUMNI_NOTIFY_URL;
      delete env.ALUMNI_NOTIFY_TOKEN;
    }
  });

  it('locks an IP out after too many wrong alumni codes', async () => {
    const x = browser('10.2.0.50');
    let last = 0;
    for (let i = 0; i < 11; i++) last = (await x('/api/alumni/start', { body: { code: `guess${i}`, name: 'Zed', pin: '123456' } })).status;
    expect(last).toBe(429);
  });
});
