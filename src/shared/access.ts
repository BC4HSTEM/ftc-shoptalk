/**
 * Mentor areas a team member can be given, without the whole mentor PIN.
 *
 * A mentor gives someone on the roster their own PIN and ticks the areas it opens. Typed on a joined phone, it opens
 * only those areas for 12 hours. The mentor PIN opens everything. The roster, joined phones and handing out PINs are
 * never grantable: they stay with mentors.
 */
export const AREAS = ['website', 'canva'] as const;
export type Area = (typeof AREAS)[number];

export const AREA_LABELS: Record<Area, string> = {
  website: 'Website & approvals',
  canva: 'Canva export',
};

/** What an area lets someone do, for the roster screen. */
export const AREA_HINTS: Record<Area, string> = {
  website: 'publish notes, approve or hide photos and videos, redo AI drafts',
  canva: 'download the Canva CSV and the notepad',
};

/** The area a mentor-only API path belongs to, or null when only mentors may use it. */
export function areaForAdminPath(path: string): Area | null {
  if (/^\/api\/admin\/captures\/[^/]+\/(publish|party)$/.test(path)) return 'website';
  if (/^\/api\/admin\/media\//.test(path)) return 'website';
  if (/^\/api\/admin\/export\//.test(path)) return 'canva';
  return null;
}

/** Keeps known areas only, once each, in AREAS order (for values read from the database). */
export function cleanAreas(v: unknown): Area[] {
  const list = Array.isArray(v) ? v : typeof v === 'string' ? safeParse(v) : [];
  return AREAS.filter((a) => list.includes(a));
}
const safeParse = (s: string): unknown[] => {
  try {
    const v = JSON.parse(s);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};
