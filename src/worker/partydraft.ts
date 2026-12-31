/**
 * Summarizer plug-in: drafts a design-process entry for a capture with Cloudflare Workers AI.
 * Only the capture's words are sent (typed note and voice-note text): never audio, photos, videos or the author.
 * It runs after the response is sent, never throws, and records any error on the capture.
 */
import type { ResolvedConfig } from '../shared/config/schema';
import { draftPrompt, draftSource, parseDraft, unsupportedNumbers } from '../shared/partydraft';

type Env = { DB: D1Database; AI?: Ai };

/** The model's text, whichever answer shape it uses. */
export function answerText(r: unknown): string {
  const o = r as { response?: unknown; choices?: { message?: { content?: string } }[]; output?: { type?: string; content?: { text?: string }[] }[] };
  if (typeof o?.response === 'string') return o.response;
  if (o?.response && typeof o.response === 'object') return JSON.stringify(o.response);
  return o?.choices?.[0]?.message?.content ?? o?.output?.find((x) => x.type === 'message')?.content?.[0]?.text ?? '';
}

export function summarizerOn(config: ResolvedConfig, env: Env): string | null {
  const s = config.plugins.summarizer;
  return s.type === 'workers-ai' && config.privacy.cloudAiAllowed && env.AI ? s.model : null;
}

/** A draft that started this long ago and never saved anything was cut off: it may be tried again. */
export const STALE_DRAFT_MS = 5 * 60_000;

/**
 * Draft one capture. Callers await it inside a request or the scheduled check, never in waitUntil:
 * Cloudflare stops waitUntil work about 30 s after the response, and the model can take that long.
 * The capture is claimed first (party_at), so two callers never draft the same note at once.
 * force: a mentor's redraft, which replaces an unchecked AI draft.
 */
export async function draftParty(
  env: Env,
  config: ResolvedConfig,
  captureId: string,
  now = () => new Date().toISOString(),
  opts: { force?: boolean } = {},
): Promise<void> {
  const model = summarizerOn(config, env);
  if (!model) return;
  const row = await env.DB.prepare(
    `SELECT c.note, c.transcript, c.party_checked_by, COALESCE(r.ai_consent, 0) AS consent
       FROM captures c LEFT JOIN roster r ON r.id = c.author_id WHERE c.id = ?`,
  )
    .bind(captureId)
    .first<{ note: string | null; transcript: string | null; party_checked_by: string | null; consent: number }>();
  if (!row || row.party_checked_by) return; // a student's checked entry is never redrafted
  if (!row.consent) return; // no AI draft until a mentor ticks this person's parent consent on the roster
  const source = draftSource(row.note, row.transcript);
  if (source.length < 20) return; // too little to sort
  const started = now();
  const stale = new Date(Date.parse(started) - STALE_DRAFT_MS).toISOString();
  const claim = await env.DB.prepare(
    `UPDATE captures SET party_at = ? WHERE id = ? AND party_checked_by IS NULL
       AND (? OR (party IS NULL AND (party_at IS NULL OR party_at < ? OR party_error IS NOT NULL)))`,
  )
    .bind(started, captureId, opts.force ? 1 : 0, stale)
    .run();
  if (!claim.meta.changes) return; // already drafted, or another caller is drafting it right now
  const save = (party: string | null, flags: string | null, error: string | null) =>
    env.DB.prepare('UPDATE captures SET party = ?, party_flags = ?, party_model = ?, party_at = ?, party_error = ? WHERE id = ?')
      .bind(party, flags, model, now(), error, captureId)
      .run();
  try {
    const steps = config.process.steps;
    const r = await env.AI!.run(model as never, {
      messages: [
        { role: 'system', content: draftPrompt(steps) },
        { role: 'user', content: source },
      ],
      // gpt-oss reasons before it answers, and the reasoning counts against this budget: 1,500 left long notes
      // with no answer at all. A five-step entry needs ~500 tokens; the rest is room to think.
      max_tokens: 4096,
      temperature: 0.2,
    } as never);
    const answer = answerText(r);
    const draft = parseDraft(answer, steps);
    if (!draft) {
      // Say what came back (never the text itself), so a mentor can tell "cut off" from "off topic".
      const why = !answer.trim() ? 'it was empty (the model ran out of room while thinking)' : `it had ${answer.length} characters but no usable JSON`;
      return void (await save(null, null, `The AI answer was not a usable entry: ${why}. Try "Sort into PARTY" again or write it by hand.`));
    }
    await save(JSON.stringify(draft), JSON.stringify(unsupportedNumbers(draft, source)), null);
  } catch (e) {
    await save(null, null, (e instanceof Error ? e.message : String(e)).slice(0, 300));
  }
}

/**
 * Notes that should have a draft but don't: the phone closed before its draft request finished, or an
 * older app version never asked. Newest first, a few at a time (each takes up to ~30 s).
 */
export async function draftMissed(env: Env, config: ResolvedConfig, teamId = 'home', limit = 4, now = () => new Date().toISOString()): Promise<number> {
  if (!summarizerOn(config, env)) return 0;
  const stale = new Date(Date.parse(now()) - STALE_DRAFT_MS).toISOString();
  const { results } = await env.DB.prepare(
    `SELECT c.id FROM captures c JOIN roster r ON r.id = c.author_id AND r.ai_consent = 1
      WHERE c.team_id = ? AND c.party IS NULL AND c.party_error IS NULL AND c.party_checked_by IS NULL
        AND (c.party_at IS NULL OR c.party_at < ?)
        AND length(coalesce(c.note, '') || coalesce(c.transcript, '')) >= 20
      ORDER BY c.received_at DESC LIMIT ?`,
  )
    .bind(teamId, stale, limit)
    .all<{ id: string }>();
  for (const r of results) await draftParty(env, config, r.id, now);
  return results.length;
}
