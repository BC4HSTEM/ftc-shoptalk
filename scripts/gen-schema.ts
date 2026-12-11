// npm run schema: writes shoptalk.schema.json so editors autocomplete and check the team config.
import { writeFileSync } from 'node:fs';
import { z } from 'zod';
import { TeamConfigSchema } from '../src/shared/config/schema';

const schema = z.toJSONSchema(TeamConfigSchema, { io: 'input', unrepresentable: 'any' });
writeFileSync('shoptalk.schema.json', JSON.stringify(schema, null, 2) + '\n');
console.log('wrote shoptalk.schema.json');
