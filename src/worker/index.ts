import { Hono } from 'hono';
import rawConfig from '../../shoptalk.config.json';
import { acronym, loadConfig } from '../shared/config/load';

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
}

// Validated once per Worker instance. A broken config fails loudly on the first request
// (and earlier: `npm run check-config` runs in CI and before every deploy).
const config = loadConfig(rawConfig);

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
  }),
);

export default {
  fetch: app.fetch,
  // Nightly session digest (milestone 6).
  async scheduled(_event: ScheduledController, _env: Env, _ctx: ExecutionContext) {},
} satisfies ExportedHandler<Env>;
