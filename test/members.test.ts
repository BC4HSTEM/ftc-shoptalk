/**
 * Team member profiles and moving someone to alumni, against a local in-memory D1 with all migrations.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import { app, type Env } from '../src/worker/index';

const JOIN = 'Carrot-Hive-42';
const PIN = '7319';
let proxy: Awaited<ReturnType<typeof getPlatformProxy<Env>>>;
let env: Env;

beforeAll(async () => {
  proxy = await getPlatformProxy<Env>({ persist: false, remoteBindings: false });
  env = { ...proxy.env, JOIN_CODE: JOIN, MENTOR_PIN: PIN, ALUMNI_CODE: 'grads', INGEST_TOKEN: 'x'.repeat(32) };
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
      const [k, v] = set.split(';')[0].split('=');
      if (v) jar.set(k, v);
      else jar.delete(k);
    }
    const type = res.headers.get('content-type') ?? '';
    return { status: res.status, body: (type.includes('json') ? await res.json() : {}) as Record<string, any> };
  };
}

describe('team member profiles', () => {
  it('a member fills in their own profile with their PIN; the team sees it once a mentor shows it; leaving makes them an alumnus', async () => {
    const m = browser('10.3.0.1');
    await m('/api/join', { body: { code: JOIN } });
    await m('/api/mentor', { body: { pin: PIN } });
    const rae = (await m('/api/admin/roster', { body: { name: 'Rae' } })).body.person.id as number;
    await m('/api/admin/starting-pin', { method: 'PUT', body: { pin: '864209' } });
    const raePin = '271828';

    const pc = browser('10.3.0.2');
    await pc('/api/join', { body: { code: JOIN } });
    expect((await pc('/api/members/me', { method: 'PATCH', body: { teamRole: 'Driver' } })).status).toBe(401);
    expect((await pc('/api/signin', { body: { personId: rae, pin: '864209' } })).body).toMatchObject({ needNewPin: true });
    await pc('/api/signin', { body: { personId: rae, pin: '864209', newPin: raePin } });
    expect((await pc('/api/members/me')).body.profile).toMatchObject({ name: 'Rae', status: null, items: [] });

    const saved = await pc('/api/members/me', { method: 'PATCH', body: { teamRole: 'Driver, CAD', seasons: ['2025-2026', '2026-2027'], fllYears: '2021-2023', futurePlans: 'Study engineering' } });
    expect(saved.body.profile).toMatchObject({ status: 'pending', seasons: ['2026-2027', '2025-2026'], fllYears: '2021-2023' });
    await pc('/api/members/me/items', { body: { title: 'Drums' } });
    await pc('/api/members/me/items', { body: { title: 'Chess', detail: 'School club' } });
    const pic = await pc('/api/members/me/photo', { method: 'PUT', raw: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(40).fill(5)]), type: 'image/jpeg' });
    expect(pic.body.profile).toMatchObject({ photoOk: false, photo: expect.stringMatching(/^\/api\/members\/photo\//) });

    // Another team phone: nothing until a mentor shows it, and the picture only once approved.
    const team = browser('10.3.0.3');
    await team('/api/join', { body: { code: JOIN } });
    expect((await team('/api/members')).body.people).toEqual([]);
    expect((await team('/api/admin/members')).status).toBe(403);
    await m(`/api/admin/members/${rae}`, { method: 'PATCH', body: { status: 'shown' } });
    const shown = (await team('/api/members')).body.people;
    expect(shown.map((p: any) => [p.name, p.items.length, p.photo])).toEqual([['Rae', 2, null]]);
    expect((await team(`/api/members/photo/${rae}`)).status).toBe(404);
    await m(`/api/admin/members/${rae}/photo`, { method: 'PATCH', body: { ok: true } });
    expect((await team(`/api/members/photo/${rae}`)).status).toBe(200);
    expect((await pc('/api/members')).body.mine).toMatchObject({ id: rae, status: 'shown' });

    // Rae moves away: a pending alumni entry with her profile and picture, and a one-time alumni PIN.
    const moved = await m(`/api/admin/members/${rae}/to-alumni`, { body: { reason: 'moved', gradYear: 2028 } });
    expect(moved.body).toMatchObject({ ok: true, name: 'Rae', pin: expect.stringMatching(/^\d{6}$/) });
    expect((await pc('/api/me')).body.person).toBeNull(); // her PIN unlock ended
    expect((await pc('/api/signin', { body: { personId: rae, pin: raePin } })).status).toBe(401);
    expect((await team('/api/members')).body.people).toEqual([]);

    const alum = (await m('/api/admin/alumni')).body.people.find((p: any) => p.name === 'Rae');
    expect(alum).toMatchObject({
      status: 'pending',
      gradYear: 2028,
      teamRoles: 'Driver, CAD',
      fllYears: '2021-2023',
      seasons: ['2026-2027', '2025-2026'],
      photoOk: true,
      photo: expect.stringMatching(/^\/api\/alumni\/photo\//),
    });
    expect(alum.items.map((i: any) => `${i.kind}:${i.title}`)).toEqual(['hobby:Drums', 'hobby:Chess', 'other:Plans when I left the team']);

    const a = browser('10.3.0.4');
    expect((await a('/api/alumni/signin', { body: { name: 'Rae', pin: moved.body.pin } })).status).toBe(200);
    expect((await a(alum.photo)).status).toBe(200);

    // An alumnus who signed up on their own already uses the name "Theo": moving a student Theo asks for a rename first.
    await browser('10.3.0.5')('/api/alumni/start', { body: { code: 'grads', name: 'Theo', pin: '192837' } });
    const theo = (await m('/api/admin/roster', { body: { name: 'Theo' } })).body.person.id as number;
    const clash = await m(`/api/admin/members/${theo}/to-alumni`, { body: { reason: 'graduated' } });
    expect(clash.status).toBe(409);
    expect(clash.body.error).toContain('Rename them on the roster');
    expect((await m('/api/admin/members')).body.people.some((p: any) => p.id === theo)).toBe(true); // still on the team
  });
});
