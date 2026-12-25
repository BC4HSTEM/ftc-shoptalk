/**
 * Team member profiles (docs/team.md), shared by the Worker and the app.
 *
 * Current members are mostly minors, so a profile holds no surname, school, place or link: the name comes from the
 * roster (first names only, set by mentors), and everything here is optional.
 */
import { z } from 'zod';
import { optText, SeasonsField, text } from './alumni';

export const MemberProfileSchema = z
  .object({
    teamRole: optText(200),
    seasons: SeasonsField,
    fllYears: optText(40),
    futurePlans: optText(500),
  })
  .partial();

/** One interest or hobby. */
export const MemberItemSchema = z.object({ title: text(120).min(1, 'Type what it is.'), detail: optText(500) });
export const MemberItemPatchSchema = MemberItemSchema.partial();

export const LEAVE_REASONS = ['graduated', 'moved', 'other'] as const;
export type LeaveReason = (typeof LEAVE_REASONS)[number];
export const LEAVE_LABELS: Record<LeaveReason, string> = { graduated: 'Graduated', moved: 'Moved away', other: 'Other reason' };
export const ToAlumniSchema = z.object({
  reason: z.enum(LEAVE_REASONS),
  /** Year they finished (or will finish) high school, for the alumni entry (optional). */
  gradYear: z.number().int().min(1990).max(2100).nullish().transform((y) => y ?? null),
});

export interface MemberItem {
  id: number;
  title: string;
  detail: string | null;
}

export type ProfileStatus = 'pending' | 'shown' | 'hidden';

export interface MemberProfile {
  /** Roster id. */
  id: number;
  name: string;
  role: 'student' | 'mentor';
  teamRole: string | null;
  seasons: string[];
  fllYears: string | null;
  futurePlans: string | null;
  items: MemberItem[];
  /** URL of their picture, or null (none, or not yet approved when the team is looking). */
  photo: string | null;
  photoOk: boolean;
  /** null: they haven't started a profile. */
  status: ProfileStatus | null;
  updatedAt: string | null;
}
