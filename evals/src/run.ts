// Runs cases through the agent loop with one driver and scores what comes out:
//   npm run eval -- --driver codex|openai|replay --out <dir> [--cases a,b] [--model m] [--effort low]
//                   [--from <dir of an earlier run>] [--cap 1] [--ledger <file>] [--concurrency 2] [--shots]
// Per case it writes <out>/<id>/{house.json, transcript.json, report.json}; and <out>/summary.{json,md}.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runTurn, type AgentMessage } from '@housecrafter/agent';
import { createHouse, serialize, type History } from '@housecrafter/domain';
import { CASES, type Case } from './cases.ts';
import { codexDriver } from './drivers/codex.ts';
import { ledgerTotal, openaiDriver } from './drivers/openai.ts';
import { replayDriver } from './drivers/replay.ts';
import type { Driver } from './drivers/types.ts';
import { FIXTURES } from './fixtures.ts';
import { score, turnRecord, type CaseReport, type TurnRecord } from './score.ts';
import { AppHistory } from './store.ts';

interface Options {
  driver: string;
  out: string;
  cases: Case[];
  model?: string;
  effort: string;
  from?: string;
  cap: number;
  ledger: string;
  concurrency: number;
  shots: boolean;
}

function parse(argv: string[]): Options {
  const flag = (name: string) => {
    const i = argv.indexOf(`--${name}`);
    return i < 0 ? undefined : argv[i + 1];
  };
  const out = flag('out');
  const driver = flag('driver');
  if (!out || !driver) throw new Error('usage: npm run eval -- --driver codex|openai|replay --out <dir> [--cases a,b] [--model m] [--effort e] [--from dir] [--cap usd] [--ledger file] [--concurrency n] [--shots]');
  const wanted = flag('cases')?.split(',');
  const cases = wanted ? wanted.map((id) => CASES.find((c) => c.id === id) ?? fail(`no case ${id}`)) : CASES;
  return {
    driver,
    out,
    cases,
    ...(flag('model') ? { model: flag('model')! } : {}),
    effort: flag('effort') ?? 'low',
    ...(flag('from') ? { from: flag('from')! } : {}),
    cap: Number(flag('cap') ?? 1),
    ledger: flag('ledger') ?? join(out, 'openai-ledger.jsonl'),
    concurrency: Number(flag('concurrency') ?? 2),
    shots: argv.includes('--shots'),
  };
}

function fail(message: string): never {
  throw new Error(message);
}

async function driverFor(o: Options, test: Case): Promise<Driver> {
  if (o.driver === 'codex') return codexDriver({ model: o.model ?? 'gpt-5.6-luna', effort: o.effort });
  if (o.driver === 'openai') return openaiDriver({ ...(o.model ? { model: o.model } : {}), ledger: o.ledger, capUsd: o.cap });
  if (o.driver === 'replay') {
    if (!o.from) fail('--driver replay needs --from <dir of an earlier run>');
    return replayDriver(JSON.parse(readFileSync(join(o.from, test.id, 'transcript.json'), 'utf8')) as AgentMessage[], `replay:${o.from}`);
  }
  return fail(`unknown driver ${o.driver}`);
}

async function runCase(o: Options, test: Case): Promise<CaseReport & { driver: string }> {
  const driver = await driverFor(o, test);
  const start = test.start ? (FIXTURES[test.start] ?? fail(`no fixture ${test.start}`))() : createHouse();
  const history = new AppHistory(start);
  let messages: AgentMessage[] = [];
  const turns: TurnRecord[] = [];
  for (const prompt of test.turns) {
    const from = messages.length;
    const sent = driver.rounds.length;
    const began = Date.now();
    let rounds = 0;
    const result = await runTurn({
      history: history as unknown as History,
      messages,
      prompt,
      send: (request) => {
        rounds++;
        return driver.send(request);
      },
    });
    messages = result.messages;
    turns.push(turnRecord(prompt, result, messages.slice(from), Math.max(rounds, driver.rounds.length - sent), (Date.now() - began) / 1000));
    if (result.stop === 'error') break;
  }
  const usage = {
    rounds: turns.reduce((n, t) => n + t.rounds, 0),
    seconds: Math.round(turns.reduce((n, t) => n + t.seconds, 0)),
    inputTokens: driver.rounds.reduce((n, r) => n + r.inputTokens, 0),
    cachedTokens: driver.rounds.reduce((n, r) => n + r.cachedTokens, 0),
    outputTokens: driver.rounds.reduce((n, r) => n + r.outputTokens, 0),
    usd: driver.rounds.reduce((n, r) => n + r.usd, 0),
  };
  const report = { ...score(test, start, history.state, turns, usage), driver: driver.label };
  const dir = join(o.out, test.id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'house.json'), serialize(history.state));
  writeFileSync(join(dir, 'transcript.json'), JSON.stringify(messages, null, 1));
  writeFileSync(join(dir, 'report.json'), JSON.stringify(report, null, 2));
  return report;
}

function markdown(reports: (CaseReport & { driver: string })[]): string {
  const lines = [`# ${reports[0]?.driver ?? ''}`, '', '| case | result | checks | rounds | tool calls | refused | sent back | seconds | failed checks |', '|---|---|---|---|---|---|---|---|---|'];
  for (const r of reports) {
    const sum = (k: 'toolCalls' | 'refused' | 'corrections') => r.turns.reduce((n, t) => n + t[k], 0);
    const failed = r.checks.filter((c) => !c.ok).map((c) => `${c.name}${c.detail ? ` (${c.detail.slice(0, 160)})` : ''}`);
    lines.push(`| ${r.id} | ${r.passed ? 'pass' : 'FAIL'} | ${r.checks.filter((c) => c.ok).length}/${r.checks.length} | ${r.usage.rounds} | ${sum('toolCalls')} | ${sum('refused')} | ${sum('corrections')} | ${r.usage.seconds} | ${failed.join('; ').replace(/\|/g, '/')} |`);
  }
  const usd = reports.reduce((n, r) => n + r.usage.usd, 0);
  lines.push('', `${reports.filter((r) => r.passed).length}/${reports.length} cases passed; ${reports.reduce((n, r) => n + r.checks.filter((c) => c.ok).length, 0)}/${reports.reduce((n, r) => n + r.checks.length, 0)} checks; metered cost $${usd.toFixed(4)}.`);
  return `${lines.join('\n')}\n`;
}

const options = parse(process.argv.slice(2));
mkdirSync(options.out, { recursive: true });
const queue = [...options.cases];
const reports: (CaseReport & { driver: string })[] = [];
await Promise.all(
  Array.from({ length: Math.max(1, options.concurrency) }, async () => {
    for (let test = queue.shift(); test; test = queue.shift()) {
      const began = Date.now();
      try {
        const report = await runCase(options, test);
        reports.push(report);
        console.log(`${report.passed ? 'pass' : 'FAIL'} ${test.id} (${report.checks.filter((c) => c.ok).length}/${report.checks.length} checks, ${report.usage.rounds} rounds, ${Math.round((Date.now() - began) / 1000)} s)`);
      } catch (error) {
        console.log(`ERROR ${test.id}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }),
);
reports.sort((a, b) => options.cases.findIndex((c) => c.id === a.id) - options.cases.findIndex((c) => c.id === b.id));
writeFileSync(join(options.out, 'summary.json'), JSON.stringify(reports, null, 2));
writeFileSync(join(options.out, 'summary.md'), markdown(reports));
if (options.driver === 'openai') console.log(`ledger total: $${ledgerTotal(options.ledger).toFixed(4)} (${options.ledger})`);
if (options.shots) {
  const { shoot } = await import('./shots.ts');
  const files = reports.map((r) => join(options.out, r.id, 'house.json'));
  // Each case's house is house.json in its own directory: photographed one directory at a time so the names stay apart.
  for (const file of files) await shoot([file], { out: join(file, '..'), views: ['iso', 'iso-back', 'front', 'low', 'top', 'plan'] });
}
console.log(readFileSync(join(options.out, 'summary.md'), 'utf8'));
