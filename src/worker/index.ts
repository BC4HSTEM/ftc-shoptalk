import { Hono } from 'hono';
import rawConfig from '../../shoptalk.config.json';
import { acronym, loadConfig } from '../shared/config/load';
import { isSessionDate, parseCapture, sessionDate } from '../shared/capture';

export interface Env {
  DB: D1Database;
  /** Optional. Photo storage needs R2, which requires a payment method on the Cloudflare account. */
  MEDIA?: R2Bucket;
}

// Validated once per Worker instance. A broken config fails loudly on the first request
// (and earlier: `npm run check-config` runs in CI and before every deploy).
const config = loadConfig(rawConfig);

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

const app = new Hono<{ Bindings: Env }>();

app.get('/api/health', (c) => c.json({ ok: true, team: config.team.name, process: acronym(config) }));

/** Public, secret-free view of the team config for the phone app. */
app.get('/api/config', (c) =>
  c.json({
    team: config.team,
    process: config.process,
    robots: config.robots,
    subsystems: config.subsystems,
    timers: config.timers,
    capture: config.capture,
    auth: config.plugins.auth.map((a) => a.type),
    transcriber: config.plugins.transcriber.type,
    photoStorage: Boolean(c.env.MEDIA),
  }),
);

/** Save a capture. Idempotent: sending the same id again is a no-op that still returns 200. */
app.post('/api/captures', async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ ok: false, errors: ['Body must be JSON'] }, 400);
  }
  const result = parseCapture(body, config);
  if (!result.ok) return c.json({ ok: false, errors: result.errors }, 400);

  const r = result.row;
  const { meta } = await c.env.DB.prepare(
    `INSERT OR IGNORE INTO captures
       (id, robot_id, subsystem_id, step_id, author, captured_at, session_date, note, has_audio, photo_count)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(r.id, r.robot_id, r.subsystem_id, r.step_id, r.author, r.captured_at, r.session_date, r.note, r.has_audio, r.photo_count)
    .run();

  return c.json({ ok: true, id: r.id, created: meta.changes > 0, sessionDate: r.session_date, photoStorage: Boolean(c.env.MEDIA) });
});

/** Upload photo n (0-based) of a capture. Needs the optional R2 binding MEDIA. */
app.put('/api/captures/:id/photos/:n', async (c) => {
  if (!c.env.MEDIA) {
    return c.json(
      { ok: false, error: 'Photo storage is not set up on this server (no R2 bucket bound as MEDIA). Photos stay on the phone.' },
      501,
    );
  }
  const id = c.req.param('id');
  const n = Number(c.req.param('n'));
  const row = await c.env.DB.prepare('SELECT photo_count FROM captures WHERE id = ?').bind(id).first<{ photo_count: number }>();
  if (!row) return c.json({ ok: false, error: 'Unknown capture. Send the capture first.' }, 404);
  if (!Number.isInteger(n) || n < 0 || n >= row.photo_count) return c.json({ ok: false, error: 'Bad photo number' }, 400);

  const type = c.req.header('content-type') ?? '';
  if (!type.startsWith('image/')) return c.json({ ok: false, error: 'Send an image' }, 415);
  const bytes = await c.req.arrayBuffer();
  if (bytes.byteLength > MAX_PHOTO_BYTES) return c.json({ ok: false, error: 'Photo too large (max 5 MB)' }, 413);

  const key = `captures/${id}/${n}.jpg`;
  await c.env.MEDIA.put(key, bytes, { httpMetadata: { contentType: type } });
  // Record the key once, even if the upload is retried.
  await c.env.DB.prepare(`UPDATE captures SET media = json_insert(media, '$[#]', ?) WHERE id = ? AND instr(media, ?) = 0`)
    .bind(key, id, `"${key}"`)
    .run();
  return c.json({ ok: true, key });
});

/** Captures for one practice day (defaults to today in the team time zone). */
app.get('/api/captures', async (c) => {
  const date = c.req.query('date') ?? sessionDate(new Date().toISOString(), config.team.timezone);
  if (!isSessionDate(date)) return c.json({ ok: false, error: 'date must be YYYY-MM-DD' }, 400);
  const { results } = await c.env.DB.prepare(
    `SELECT id, robot_id AS robotId, subsystem_id AS subsystemId, step_id AS stepId, author, captured_at AS capturedAt,
            note, has_audio AS hasAudio, photo_count AS photoCount, media, status
       FROM captures WHERE session_date = ? ORDER BY captured_at DESC`,
  )
    .bind(date)
    .all();
  return c.json({ ok: true, date, captures: results });
});

export default {
  fetch: app.fetch,
  // Nightly session digest (milestone 6).
  async scheduled(_event: ScheduledController, _env: Env, _ctx: ExecutionContext) {},
} satisfies ExportedHandler<Env>;
