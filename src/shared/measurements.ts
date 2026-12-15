/**
 * Measurements: the numbers behind the notebook. Two kinds:
 * - mechanism: a robot mechanism's numbers (roller gap, spin-up time, arm length);
 * - field: the team's practice field build, checked against the game manual (element heights, positions).
 * With a target and tolerance, each measurement passes or fails, which makes T (Test & Measure) evidence.
 */
import { resolveRobotId } from './robots';
import { z } from 'zod';
import type { ResolvedConfig } from './config/schema';
import { sessionDate } from './capture';
import { seasonFor } from './season';

export const UNITS = ['mm', 'cm', 'in', 'ft', '°', 'g', 'kg', 'lb', 's', 'ms', 'rpm', 'ticks/s', 'V', 'A', '%', 'count'] as const;

const text = (max: number) => z.string().trim().max(max).optional().transform((s) => s || undefined);

export const MeasurementSchema = z
  .object({
    id: z.uuid(),
    kind: z.enum(['mechanism', 'field']),
    robotId: z.string().min(1).optional(),
    subsystemId: z.string().min(1).optional(),
    element: text(60),
    what: z.string().trim().min(1, 'Say what was measured').max(80),
    value: z.number().finite(),
    unit: z.enum(UNITS),
    target: z.number().finite().optional(),
    tolerance: z.number().finite().nonnegative().optional(),
    method: text(200),
    source: text(120),
    stepId: z.string().min(1).optional(),
    note: text(2000),
    authorId: z.number().int().positive(),
    measuredAt: z.iso.datetime({ offset: true }),
  })
  .superRefine((m, ctx) => {
    if (m.kind === 'mechanism' && !m.robotId) ctx.addIssue({ code: 'custom', path: ['robotId'], message: 'Pick the robot' });
    if (m.kind === 'field' && !m.element) ctx.addIssue({ code: 'custom', path: ['element'], message: 'Name the field element, e.g. hive' });
    if (m.tolerance !== undefined && m.target === undefined) ctx.addIssue({ code: 'custom', path: ['tolerance'], message: 'A tolerance needs a target' });
  });
export type Measurement = z.infer<typeof MeasurementSchema>;

export type MeasurementRow = {
  id: string;
  season: string;
  kind: 'mechanism' | 'field';
  robot_id: string | null;
  subsystem_id: string | null;
  element: string | null;
  what: string;
  value: number;
  unit: string;
  target: number | null;
  tolerance: number | null;
  method: string | null;
  source: string | null;
  step_id: string | null;
  note: string | null;
  author_id: number;
  measured_at: string;
  session_date: string;
};

/** Validate against the schema and the team config. */
export function parseMeasurement(body: unknown, config: ResolvedConfig): { ok: true; row: MeasurementRow } | { ok: false; errors: string[] } {
  const parsed = MeasurementSchema.safeParse(body);
  if (!parsed.success) return { ok: false, errors: parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`) };
  const m = parsed.data;
  if (m.robotId) m.robotId = resolveRobotId(m.robotId, config.robots) ?? m.robotId;   // an old id (alias) becomes the current one
  const errors: string[] = [];
  if (m.robotId && !config.robots.some((r) => r.id === m.robotId)) errors.push(`robotId: unknown robot "${m.robotId}"`);
  if (m.subsystemId && !config.subsystems.some((s) => s.id === m.subsystemId)) errors.push(`subsystemId: unknown subsystem "${m.subsystemId}"`);
  if (m.stepId && !config.process.steps.some((s) => s.id === m.stepId)) errors.push(`stepId: unknown step "${m.stepId}"`);
  if (errors.length) return { ok: false, errors };
  const date = sessionDate(m.measuredAt, config.team.timezone);
  const field = m.kind === 'field';
  return {
    ok: true,
    row: {
      id: m.id,
      season: seasonFor(config, date).id,
      kind: m.kind,
      robot_id: field ? null : m.robotId!,
      subsystem_id: field ? null : (m.subsystemId ?? null),
      element: field ? m.element!.toLowerCase() : null,
      what: m.what,
      value: m.value,
      unit: m.unit,
      target: m.target ?? null,
      tolerance: m.tolerance ?? null,
      method: m.method ?? null,
      source: m.source ?? null,
      step_id: m.stepId ?? null,
      note: m.note ?? null,
      author_id: m.authorId,
      measured_at: m.measuredAt,
      session_date: date,
    },
  };
}

/** pass / fail against target ± tolerance; null without a target. Without a tolerance, it must match exactly. */
export function verdict(value: number, target: number | null, tolerance: number | null): 'pass' | 'fail' | null {
  if (target === null) return null;
  return Math.abs(value - target) <= (tolerance ?? 0) + 1e-9 ? 'pass' : 'fail';
}

/** "12.5 cm (target 12 ± 1, pass)" */
export function describeMeasurement(m: { value: number; unit: string; target: number | null; tolerance: number | null }): string {
  const v = verdict(m.value, m.target, m.tolerance);
  const spec = m.target === null ? '' : ` (target ${m.target}${m.tolerance ? ` ± ${m.tolerance}` : ''} ${m.unit}, ${v})`;
  return `${m.value} ${m.unit}${spec}`;
}
