import party from './party.json';
import aipci from './aipci.json';

/** Built-in process presets. A team config can say `"process": "party"` instead of spelling it out. */
export const PRESETS: Record<string, unknown> = { party, aipci };
