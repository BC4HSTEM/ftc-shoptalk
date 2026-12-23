/**
 * Practice listener (step 1): a mentor's shared laptop or iPad listens through practice and turns it into text.
 * Audio is cut into short pieces, each piece is transcribed on the device and then thrown away.
 * The text stays on that device. If the team set up docs/listen-to-doc.gs, each piece also goes to the team's own
 * Google Doc (through ShopTalk, so the doc's address and token stay secret). No AI sees it.
 */

import { z } from 'zod';

/** One transcribed piece of practice. sent: it reached the team's Google Doc (only when that is set up). */
export type ListenPiece = { startedAt: string; endedAt: string; text: string; sent?: boolean };

/** What the listen page sends to ShopTalk for the team's Google Doc. */
export const ListenPieceSchema = z.object({
  startedAt: z.string().datetime(),
  endedAt: z.string().datetime(),
  text: z.string().trim().min(1).max(20_000),
});

/** How long each recorded piece is before it is transcribed (and its audio dropped). */
export const PIECE_SECONDS = 120;

/** Loudness (RMS) under which a piece counts as quiet and is skipped: Whisper invents words in silence. */
export const QUIET_RMS = 0.004;

/** Root-mean-square loudness of 16 kHz samples, 0 for none. */
export function rms(samples: Float32Array): number {
  if (!samples.length) return 0;
  let sum = 0;
  for (const s of samples) sum += s * s;
  return Math.sqrt(sum / samples.length);
}

export const isQuiet = (samples: Float32Array, threshold = QUIET_RMS) => rms(samples) < threshold;

/** What Whisper tends to "hear" in noise or silence. A piece that says only these is dropped. */
const NOISE = /^[\s.,!?-]*(\[[^\]]*\]|\([^)]*\)|thank you\.?|thanks for watching!?|you|bye\.?|♪+)?[\s.,!?-]*$/i;

/** The piece's text, cleaned, or '' when it holds nothing worth keeping. */
export function cleanPiece(text: string): string {
  const t = text.replace(/\[BLANK_AUDIO\]/gi, ' ').replace(/\s+/g, ' ').trim();
  return NOISE.test(t) ? '' : t;
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** The whole practice as plain text, one time-stamped paragraph per piece. */
export function formatPractice(pieces: ListenPiece[], time: (iso: string) => string = clock): string {
  return pieces.map((p) => `[${time(p.startedAt)}–${time(p.endedAt)}] ${p.text}`).join('\n\n');
}

/** IndexedDB key for one practice day's text on this device. */
export const practiceKey = (d: Date) => `listen:${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
