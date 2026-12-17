import { readFileSync, writeFileSync } from 'node:fs';
import { createActions } from '@housecrafter/domain';
import { expect, it } from 'vitest';
import { functionTools } from '../src/index.ts';

// The API ships the tools as JSON so it runs without the domain's TypeScript; this keeps the copy in step.
const file = new URL('../../../api/src/agent-tools.json', import.meta.url);

it('api/src/agent-tools.json is the domain registry (npm run export-tools rewrites it)', () => {
  const tools = `${JSON.stringify(functionTools(createActions()), null, 2)}\n`;
  if (process.env.UPDATE_TOOLS) writeFileSync(file, tools);
  expect(readFileSync(file, 'utf8')).toBe(tools);
  expect(JSON.parse(tools)).toHaveLength(38);
});
