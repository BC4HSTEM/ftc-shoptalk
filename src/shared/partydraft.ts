/**
 * AI draft of a design-process entry (PARTY for this team) from a capture's words. The model only sorts and
 * tidies what the builder said; ShopTalk then checks every number in the draft against the original words
 * and flags any that are not there. Drafts are always shown as drafts, next to the original words.
 */
import type { ResolvedConfig } from './config/schema';

type Steps = ResolvedConfig['process']['steps'];

export interface PartyDraft {
  /** Step id → text ("" when the builder said nothing for that step). */
  steps: Record<string, string>;
  /** Numbers in the draft that are not in the builder's words: check these. */
  flags: string[];
  model: string;
  at: string;
}

export function draftPrompt(steps: Steps): string {
  const list = steps.map((s) => `${s.id}: ${s.letter} = ${s.name}. ${s.description}`).join('\n');
  const shape = `{${steps.map((s) => `"${s.id}":""`).join(',')}}`;
  return [
    "You turn a high-school robotics team's practice note (spoken or typed) into an engineering notebook entry, sorted into the team's design-process steps:",
    list,
    'Rules: use ONLY facts in the note. Never invent numbers, parts, results or reasons. Keep every number and unit exactly as said.',
    'If the note says nothing for a step, use "". Short, plain sentences a student would write. Leave out people\'s names.',
    `Answer with JSON only: ${shape}`,
  ].join('\n');
}

/** The model's answer → step texts, or null if it is not the JSON asked for. Tolerates ```json fences. */
export function parseDraft(answer: string, steps: Steps): Record<string, string> | null {
  const start = answer.indexOf('{');
  const end = answer.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let obj: unknown;
  try {
    obj = JSON.parse(answer.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!obj || typeof obj !== 'object') return null;
  const o = obj as Record<string, unknown>;
  const out: Record<string, string> = {};
  for (const s of steps) {
    // Accept the step id, its letter or its name as the key: smaller models mix these up.
    const v = o[s.id] ?? o[s.letter] ?? o[s.name];
    out[s.id] = typeof v === 'string' ? v.trim().slice(0, 2000) : '';
  }
  return Object.values(out).some(Boolean) ? out : null;
}

const numbers = (t: string) => t.match(/\d+(?:\.\d+)?/g) ?? [];

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
/** Spoken numbers up to 99 ("nine", "twenty five", "a hundred") as digits, so "ran ten balls" supports "10". */
export function spokenToDigits(t: string): string {
  const word = (w: string) => {
    const lw = w.toLowerCase();
    if (lw === 'hundred') return 100;
    const o = ONES.indexOf(lw);
    if (o >= 0) return o;
    const d = TENS.indexOf(lw);
    return d >= 2 ? d * 10 : -1;
  };
  return t
    .replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[\s-](one|two|three|four|five|six|seven|eight|nine)\b/gi, (_, a, b) => String(word(a) + word(b)))
    .replace(/\b(a|one) hundred\b/gi, '100')
    .replace(/\b[a-z]+\b/gi, (w) => (word(w) >= 0 ? String(word(w)) : w));
}

/** Numbers the draft uses that the builder never said ("2,800" and "2800" count as the same). */
export function unsupportedNumbers(draft: Record<string, string>, source: string): string[] {
  const said = new Set(numbers(spokenToDigits(source).replace(/(\d),(\d{3})/g, '$1$2')));
  const used = Object.values(draft).flatMap((t) => numbers(t.replace(/(\d),(\d{3})/g, '$1$2')));
  return [...new Set(used.filter((n) => !said.has(n)))];
}

/** The text worth drafting from: the typed note and the voice-note words. */
export const draftSource = (note: string | null, transcript: string | null) => [note, transcript].filter((t) => t && t.trim()).join('\n').trim();
