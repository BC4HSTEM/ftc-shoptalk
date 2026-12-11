// npm run check-config: validate shoptalk.config.json and print a friendly summary.
import { readFileSync } from 'node:fs';
import { acronym, ConfigError, loadConfig } from '../src/shared/config/load';

const file = process.argv[2] ?? 'shoptalk.config.json';
try {
  const c = loadConfig(JSON.parse(readFileSync(file, 'utf8')));
  console.log(`✓ ${file} is valid`);
  console.log(`  Team:       ${c.team.name}${c.team.number ? ` #${c.team.number}` : ''} (${c.team.timezone})`);
  console.log(`  Process:    ${acronym(c)}: ${c.process.steps.map((s) => s.name).join(' → ')}`);
  console.log(`  Robots:     ${c.robots.map((r) => r.name).join(', ')}`);
  console.log(`  Sign-in:    ${c.plugins.auth.map((a) => a.type).join(', ')}`);
  console.log(`  Transcribe: ${c.plugins.transcriber.type}   Summarize: ${c.plugins.summarizer.type}`);
  console.log(`  Deliver to: ${c.plugins.deliveries.map((d) => d.type).join(', ')}`);
} catch (e) {
  console.error(e instanceof ConfigError ? e.message : e);
  process.exit(1);
}
