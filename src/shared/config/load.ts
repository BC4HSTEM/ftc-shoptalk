import { z } from 'zod';
import { PRESETS } from './presets';
import { ProcessSchema, TeamConfigSchema, type ResolvedConfig } from './schema';

export class ConfigError extends Error {
  constructor(public readonly problems: string[]) {
    super(`shoptalk.config.json has ${problems.length} problem(s):\n` + problems.map((p) => `  • ${p}`).join('\n'));
    this.name = 'ConfigError';
  }
}

function describe(err: z.ZodError, prefix = ''): string[] {
  return err.issues.map((i) => {
    const path = [prefix, ...i.path.map(String)].filter(Boolean).join('.');
    return path ? `${path}: ${i.message}` : i.message;
  });
}

/** Validate a raw team config and resolve its process preset. Throws ConfigError with readable messages. */
export function loadConfig(raw: unknown): ResolvedConfig {
  const parsed = TeamConfigSchema.safeParse(raw);
  if (!parsed.success) throw new ConfigError(describe(parsed.error));
  const config = parsed.data;

  let processRaw: unknown = config.process;
  if (typeof config.process === 'string') {
    processRaw = PRESETS[config.process];
    if (!processRaw) {
      throw new ConfigError([`process: unknown preset "${config.process}" (built-in: ${Object.keys(PRESETS).join(', ')})`]);
    }
  }
  const process = ProcessSchema.safeParse(processRaw);
  if (!process.success) throw new ConfigError(describe(process.error, 'process'));

  return { ...config, process: process.data };
}

/** "PARTY" for the PARTY preset. */
export const acronym = (c: ResolvedConfig) => c.process.steps.map((s) => s.letter).join('');
