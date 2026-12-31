/**
 * A capture: one voice note, photos, short videos and/or typed note sent from a phone.
 * The phone creates the id, so retrying an upload after being offline never makes duplicates.
 */
import { resolveRobotId } from './robots';
import { z } from 'zod';
import type { ResolvedConfig } from './config/schema';
import { seasonFor } from './season';

export const CaptureSchema = z.object({
  id: z.uuid(),
  robotId: z.string().min(1),
  subsystemId: z.string().min(1).optional(),
  stepId: z.string().min(1),
  /** Roster id of the person talking. The server looks up the name, so a phone can't invent authors. */
  authorId: z.number().int().positive(),
  /** ISO 8601 time on the phone when the capture was made. */
  capturedAt: z.iso.datetime({ offset: true }),
  note: z.string().max(4000).optional(),
  hasAudio: z.boolean(),
  /** build = hardware, dev = code. Phone captures default to build. */
  track: z.enum(['build', 'dev']).default('build'),
  photoCount: z.number().int().min(0).max(10),
  videoCount: z.number().int().min(0).max(4).default(0),
  /** FLL Challenge: ids of the missions this note is about (the team's mission list). */
  missions: z.array(z.string().min(1).max(40)).max(30).default([]),
});
export type Capture = z.infer<typeof CaptureSchema>;

/** Practice day (YYYY-MM-DD) in the team's time zone. 11:30pm and 12:30am are different sessions. */
export function sessionDate(isoTime: string, timeZone: string): string {
  // en-CA formats dates as YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(isoTime),
  );
}

export type CaptureRow = {
  id: string;
  robot_id: string;
  subsystem_id: string | null;
  step_id: string;
  author_id: number;
  captured_at: string;
  session_date: string;
  season: string;
  track: 'build' | 'dev';
  note: string | null;
  has_audio: number;
  photo_count: number;
  video_count: number;
  /** JSON list of mission ids. */
  missions: string;
};

/** Validate a raw request body against the schema AND the team config. Pure, so it is easy to test. */
export function parseCapture(
  body: unknown,
  config: ResolvedConfig,
): { ok: true; capture: Capture; row: CaptureRow } | { ok: false; errors: string[] } {
  const parsed = CaptureSchema.safeParse(body);
  if (!parsed.success) {
    return { ok: false, errors: parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`) };
  }
  const c = parsed.data;
  c.robotId = resolveRobotId(c.robotId, config.robots) ?? c.robotId;   // an old id (alias) becomes the current one
  const errors: string[] = [];
  if (!config.robots.some((r) => r.id === c.robotId)) errors.push(`robotId: unknown robot "${c.robotId}"`);
  if (!config.process.steps.some((s) => s.id === c.stepId)) errors.push(`stepId: unknown step "${c.stepId}"`);
  if (c.subsystemId) {
    const sub = config.subsystems.find((s) => s.id === c.subsystemId);
    if (!sub) errors.push(`subsystemId: unknown subsystem "${c.subsystemId}"`);
    else if (sub.robots && !sub.robots.includes(c.robotId)) {
      errors.push(`subsystemId: "${c.subsystemId}" is not on robot "${c.robotId}"`);
    }
  }
  const unknown = c.missions.filter((m) => !(config.missions ?? []).some((x) => x.id === m));
  if (unknown.length) errors.push(`missions: unknown mission ${unknown.map((m) => `"${m}"`).join(', ')}`);
  if (c.photoCount > config.capture.maxPhotos) errors.push(`photoCount: at most ${config.capture.maxPhotos} photos`);
  if (c.videoCount > config.capture.maxVideos) errors.push(`videoCount: at most ${config.capture.maxVideos} videos`);
  if (!c.hasAudio && c.photoCount === 0 && c.videoCount === 0 && !c.note?.trim()) errors.push('Empty capture: add a voice note, photo, video or note');
  if (errors.length) return { ok: false, errors };

  const date = sessionDate(c.capturedAt, config.team.timezone);
  return {
    ok: true,
    capture: c,
    row: {
      id: c.id,
      robot_id: c.robotId,
      subsystem_id: c.subsystemId ?? null,
      step_id: c.stepId,
      author_id: c.authorId,
      captured_at: c.capturedAt,
      session_date: date,
      season: seasonFor(config, date).id,
      track: c.track,
      note: c.note?.trim() || null,
      has_audio: c.hasAudio ? 1 : 0,
      photo_count: c.photoCount,
      video_count: c.videoCount,
      missions: JSON.stringify([...new Set(c.missions)]),
    },
  };
}

export const isSessionDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
