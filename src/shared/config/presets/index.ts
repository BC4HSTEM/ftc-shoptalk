import party from './party.json';
import aipci from './aipci.json';
import engineering from './engineering.json';

/**
 * Built-in process presets. A team config can say `"process": "party"` instead of spelling it out.
 * - engineering: the five-stage cycle in FIRST's FIRST Tech Challenge classroom curriculum (identify, brainstorm, design,
 *   build, test, then redesign). A good starting point for a new team. Not endorsed by FIRST.
 * - party: BC4HSTEM Partytime ^s's own PARTY.
 * - aipci: Ask, Imagine, Plan, Create, Improve.
 */
export const PRESETS: Record<string, unknown> = { engineering, party, aipci };
