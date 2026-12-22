import party from './party.json';
import aipci from './aipci.json';
import ideas from './ideas.json';

/**
 * Built-in process presets. A team config can say `"process": "party"` instead of spelling it out.
 * - ideas: IDEAS (Identify, Develop ideas, Engineer a plan, Assemble a prototype, Study the results, then redesign), the
 *   five stages of FIRST's FIRST Tech Challenge classroom curriculum with one letter each. A good starting point for a
 *   new team. Not endorsed by FIRST.
 * - party: BC4HSTEM Partytime ^s's own PARTY.
 * - aipci: Ask, Imagine, Plan, Create, Improve.
 */
export const PRESETS: Record<string, unknown> = { ideas, party, aipci };
