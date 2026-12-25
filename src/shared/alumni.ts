/**
 * Alumni (docs/alumni.md): what a former team member can say about themselves, shared by the Worker and the app.
 *
 * Each person has a short profile and any number of items of each kind: several schools, jobs, hobbies and so on.
 */
import { z } from 'zod';

export const ITEM_KINDS = ['school', 'work', 'hobby', 'volunteer', 'award', 'other'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

/** Heading, the "add" button's noun, and hints for the two main boxes. */
export const KIND_INFO: Record<ItemKind, { heading: string; noun: string; title: string; place: string }> = {
  school: { heading: 'School', noun: 'school', title: 'What you studied, e.g. Mechanical engineering', place: 'School, e.g. WVU' },
  work: { heading: 'Work', noun: 'job', title: 'Job title, e.g. Software engineer', place: 'Where, e.g. the company' },
  hobby: { heading: 'Hobbies', noun: 'hobby', title: 'e.g. Rock climbing', place: 'Where or with whom (optional)' },
  volunteer: { heading: 'Volunteering', noun: 'volunteer role', title: 'e.g. FTC judge, robotics coach', place: 'Organization or event' },
  award: { heading: 'Awards', noun: 'award', title: 'e.g. Dean’s list', place: 'Who gave it' },
  other: { heading: 'Other', noun: 'item', title: 'Anything else worth sharing', place: '(optional)' },
};

/**
 * FIRST Tech Challenge seasons, newest first, for "which seasons were you on the team?". Add the new season each
 * September (its id matches the config's season.id).
 */
export const FTC_SEASONS: { id: string; name: string }[] = [
  { id: '2026-2027', name: 'BIOBUZZ' },
  { id: '2025-2026', name: 'DECODE' },
  { id: '2024-2025', name: 'INTO THE DEEP' },
  { id: '2023-2024', name: 'CENTERSTAGE' },
  { id: '2022-2023', name: 'POWERPLAY' },
  { id: '2021-2022', name: 'FREIGHT FRENZY' },
  { id: '2020-2021', name: 'ULTIMATE GOAL' },
  { id: '2019-2020', name: 'SKYSTONE' },
  { id: '2018-2019', name: 'ROVER RUCKUS' },
  { id: '2017-2018', name: 'RELIC RECOVERY' },
  { id: '2016-2017', name: 'VELOCITY VORTEX' },
  { id: '2015-2016', name: 'RES-Q' },
  { id: '2014-2015', name: 'CASCADE EFFECT' },
  { id: '2013-2014', name: 'BLOCK PARTY!' },
  { id: '2012-2013', name: 'RING IT UP!' },
];
const SEASON_IDS = new Set(FTC_SEASONS.map((s) => s.id));
/** "2019–2020 SKYSTONE". */
export const seasonLabel = (id: string) => `${id.replace('-', '–')} ${FTC_SEASONS.find((s) => s.id === id)?.name ?? ''}`.trim();

/** A personal alumni PIN: digits only, chosen by the person. */
export const PIN_MIN = 6;
export const PIN_MAX = 12;
export const PinSchema = z
  .string()
  .trim()
  .regex(new RegExp(`^\\d{${PIN_MIN},${PIN_MAX}}$`), `Use ${PIN_MIN} to ${PIN_MAX} digits.`);

const thisYear = () => new Date().getUTCFullYear();
export const text = (max: number) => z.string().trim().max(max);
export const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((s) => (s ? s : null));
const year = z
  .number()
  .int()
  .min(1990)
  .refine((y) => y <= thisYear() + 10, 'That year is too far ahead.')
  .nullish()
  .transform((y) => y ?? null);
/** Only https links, so a link can never run script. */
const url = z
  .string()
  .trim()
  .max(300)
  .nullish()
  .transform((s) => (s ? s : null))
  .refine((s) => s === null || /^https:\/\/[^\s<>"]+$/i.test(s), 'Links must start with https://');

/** FTC seasons ticked: known ids only, stored newest first (optional). */
export const SeasonsField = z
  .array(z.string().refine((id) => SEASON_IDS.has(id), 'Unknown season.'))
  .max(FTC_SEASONS.length)
  .nullish()
  .transform((list) => FTC_SEASONS.map((s) => s.id).filter((id) => (list ?? []).includes(id)));

export const NameSchema = text(60).min(2, 'Type your name.');

export const ProfileSchema = z.object({
  name: NameSchema,
  gradYear: year,
  teamYears: optText(40),
  /** Years in FIRST LEGO League, free text (optional). */
  fllYears: optText(40),
  /** FTC seasons they were on the team, newest first (optional). */
  seasons: SeasonsField,
  teamRoles: optText(200),
  message: optText(1000),
});
export const ProfilePatchSchema = ProfileSchema.partial();
export type Profile = z.output<typeof ProfileSchema>;

export const StartSchema = ProfileSchema.pick({ name: true, gradYear: true }).extend({ code: z.string(), pin: PinSchema });
export const SignInSchema = z.object({ name: z.string().trim().min(1), pin: z.string() });
export const PinChangeSchema = z.object({ current: z.string(), next: PinSchema });

export const ItemSchema = z
  .object({
    kind: z.enum(ITEM_KINDS),
    title: text(120).min(1, 'Type what it is.'),
    place: optText(120),
    startYear: year,
    endYear: year,
    detail: optText(1000),
    url,
  })
  .refine((i) => !(i.startYear && i.endYear && i.endYear < i.startYear), { message: 'The end year is before the start year.', path: ['endYear'] });
export const ItemPatchSchema = z
  .object({
    title: text(120).min(1, 'Type what it is.'),
    place: optText(120),
    startYear: year,
    endYear: year,
    detail: optText(1000),
    url,
  })
  .partial();
export type ItemInput = z.output<typeof ItemSchema>;

export interface AlumniItem {
  id: number;
  kind: ItemKind;
  title: string;
  place: string | null;
  startYear: number | null;
  endYear: number | null;
  detail: string | null;
  url: string | null;
}

export type AlumniStatus = 'pending' | 'shown' | 'hidden';

export interface AlumniPerson extends Profile {
  id: number;
  status: AlumniStatus;
  items: AlumniItem[];
  updatedAt: string;
  /** URL of their picture, or null (none, or not yet approved when the team is looking). */
  photo: string | null;
  /** Whether a mentor has approved the current picture for the team. */
  photoOk: boolean;
}

/** "2019–2023", "2021–now", "2020", or "" for an item's years. */
export function yearsText(i: Pick<AlumniItem, 'startYear' | 'endYear'>): string {
  if (i.startYear && i.endYear) return i.startYear === i.endYear ? String(i.startYear) : `${i.startYear}–${i.endYear}`;
  if (i.startYear) return `${i.startYear}–now`;
  if (i.endYear) return String(i.endYear);
  return '';
}

/** Items in a steady order: by kind, then newest first (still-there items first), then as added. */
export function sortItems(items: AlumniItem[]): AlumniItem[] {
  const rank = (k: ItemKind) => ITEM_KINDS.indexOf(k);
  const key = (i: AlumniItem) => (i.startYear && !i.endYear ? 9999 : (i.endYear ?? i.startYear ?? 0));
  return [...items].sort((a, b) => rank(a.kind) - rank(b.kind) || key(b) - key(a) || a.id - b.id);
}
