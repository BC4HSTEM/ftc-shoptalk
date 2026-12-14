/**
 * Summarizer plug-in: drafts a design-process entry for a capture with Cloudflare Workers AI.
 * Only the capture's words are sent (typed note and voice-note text): never audio, photos or the author.
 * It runs after the response is sent, never throws, and records any error on the capture.
 */
import type { ResolvedConfig } from '../shared/config/schema';
import { draftPrompt, draftSource, parseDraft, unsupportedNumbers } from '../shared/partydraft';

type Env = { DB: D1Database; AI?: Ai };

/** The model's text, whichever answer shape it uses. */
function answerText(r: unknown): string {
  const o = r as { response?: unknown; choices?: { message?: { content?: string } }[]; output?: { type?: string; content?: { text?: string }[] }[] };
  if (typeof o?.response === 'string') return o.response;
  if (o?.response && typeof o.response === 'object') return JSON.stringify(o.response);
  return o?.choices?.[0]?.message?.content ?? o?.output?.find((x) => x.type === 'message')?.content?.[0]?.text ?? '';
}

export function summarizerOn(config: ResolvedConfig, env: Env): string | null {
  const s = config.plugins.summarizer;
  return s.type === 'workers-ai' && config.privacy.cloudAiAllowed && env.AI ? s.model : null;
}

export async function draftParty(env: Env, config: ResolvedConfig, captureId: string, now = () => new Date().toISOString()): Promise<void> {
  const model = summarizerOn(config, env);
  if (!model) return;
  const row = await env.DB.prepare('SELECT note, transcript, party_checked_by FROM captures WHERE id = ?')
    .bind(captureId)
    .first<{ note: string | null; transcript: string | null; party_checked_by: string | null }>();
  if (!row || row.party_checked_by) return; // a student's checked entry is never redrafted
  const source = draftSource(row.note, row.transcript);
  if (source.length < 20) return; // too little to sort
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
      max_tokens: 1500,
      temperature: 0.2,
    } as never);
    const draft = parseDraft(answerText(r), steps);
    if (!draft) return void (await save(null, null, 'The AI answer was not a usable entry.'));
    await save(JSON.stringify(draft), JSON.stringify(unsupportedNumbers(draft, source)), null);
  } catch (e) {
    await save(null, null, (e instanceof Error ? e.message : String(e)).slice(0, 300));
  }
}
