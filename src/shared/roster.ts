/**
 * The roster: who can be picked as the author of a capture.
 * First names or nicknames only. Students are minors, so no surnames, emails or phone numbers.
 */
import { z } from 'zod';
import { AREAS } from './access';

export const ROLES = ['student', 'mentor'] as const;
export type Role = (typeof ROLES)[number];

export interface RosterPerson {
  id: number;
  name: string;
  role: Role;
  active: boolean;
}

/** Letters (any language), spaces, apostrophes, dots and dashes; up to 30 characters; no @ or digits-only names. */
const name = z
  .string()
  .trim()
  .min(1, 'Type a name')
  .max(30, 'Keep it to 30 characters: a first name or nickname')
  .regex(/^[\p{L}][\p{L}\p{M} .'’-]*\d?$/u, 'Use a first name or nickname (letters, spaces, dashes; one digit at the end is OK, e.g. "Sam 2")');

/** A GitHub username: letters, digits and single dashes, up to 39 characters; '' clears it. */
export const GITHUB_LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const githubLogin = z
  .string()
  .trim()
  .transform((s) => s.replace(/^@/, ''))
  .refine((s) => s === '' || GITHUB_LOGIN.test(s), 'Type their GitHub username, e.g. rae-bc4h (letters, digits and dashes)');

export const NewPersonSchema = z.object({ name, role: z.enum(ROLES).default('student') });
export const PersonPatchSchema = z
  .object({ name, role: z.enum(ROLES), active: z.boolean(), areas: z.array(z.enum(AREAS)), githubLogin, aiConsent: z.boolean() })
  .partial()
  .refine((p) => Object.keys(p).length > 0, 'Send at least one of name, role, active, areas, githubLogin, aiConsent');

export const issues = (e: z.ZodError) => e.issues.map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message));
