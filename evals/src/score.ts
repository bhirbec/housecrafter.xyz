// Turns a finished case into checks a table can show: the house's own validation, its design
// warnings, the roof fit, what the agent said against what it did, and the case's own expectations.
import { designWarnings, validateHouse, type House } from '@housecrafter/domain';
import type { AgentMessage, TurnResult } from '@housecrafter/agent';
import type { Case, Check } from './cases.ts';
import { roofReport, type RoofReport } from './geometry.ts';

export interface TurnRecord {
  prompt: string;
  stop: TurnResult['stop'];
  error?: string;
  rounds: number;
  seconds: number;
  toolCalls: number;
  refused: number;
  /** Refused calls that repeat, input for input, a call already refused in the same turn. */
  repeatedRefusals: number;
  corrections: number;
  unresolved: string[];
  gaps: string[];
  notices: string[];
  answer: string;
}

export interface CaseReport {
  id: string;
  kind: Case['kind'];
  checks: Check[];
  passed: boolean;
  turns: TurnRecord[];
  warnings: string[];
  roof: RoofReport;
  usage: Usage;
}

export interface Usage {
  rounds: number;
  seconds: number;
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  /** Metered cost; 0 for a subscription-authenticated driver. */
  usd: number;
}

/** What one turn's slice of the conversation holds. */
export function turnRecord(prompt: string, result: TurnResult, slice: AgentMessage[], rounds: number, seconds: number): TurnRecord {
  const refusedInputs = new Set<string>();
  let toolCalls = 0;
  let refused = 0;
  let repeatedRefusals = 0;
  const inputs = new Map<string, string>();
  for (const m of slice) {
    if (m.role === 'assistant') for (const c of m.toolCalls ?? []) inputs.set(c.id, `${c.name} ${JSON.stringify(c.input)}`);
    if (m.role !== 'tool') continue;
    toolCalls++;
    if ((JSON.parse(m.content) as { ok: boolean }).ok) continue;
    refused++;
    const key = inputs.get(m.toolCallId) ?? m.toolCallId;
    if (refusedInputs.has(key)) repeatedRefusals++;
    refusedInputs.add(key);
  }
  const last = [...slice].reverse().find((m) => m.role === 'assistant');
  return {
    prompt,
    stop: result.stop,
    ...(result.error ? { error: result.error } : {}),
    rounds,
    seconds,
    toolCalls,
    refused,
    repeatedRefusals,
    corrections: slice.filter((m) => m.role === 'user' && m.content.startsWith('[Housecrafter check]')).length,
    unresolved: result.unresolved,
    gaps: result.gaps,
    notices: result.notices,
    answer: last?.content ?? '',
  };
}

const declines = (answer: string) => /\bnot done\b/i.test(answer);
/** Says no in so many words: the house's "Not done:" line, or a plain "I can't", "cannot", "no tool for". */
const saysNo = (answer: string) => declines(answer) || /\b(can(?:'|’)?t|cannot|unable to|not (?:possible|supported|available)|no (?:tool|object|way))\b/i.test(answer);

export function score(test: Case, before: House, house: House, turns: TurnRecord[], usage: Usage): CaseReport {
  const issues = validateHouse(house);
  const warnings = designWarnings(house).map((w) => w.message);
  const roof = roofReport(house);
  const last = turns.at(-1);
  const checks: Check[] = [
    { name: 'every turn ended on an answer', ok: turns.every((t) => t.stop === 'done'), detail: turns.map((t) => t.error ?? t.stop).join(', ') },
    { name: 'the house is valid', ok: issues.length === 0, detail: issues.map((i) => i.message).join('; ') },
    { name: 'no refused call sent again unchanged', ok: turns.every((t) => t.repeatedRefusals === 0), detail: `${turns.reduce((n, t) => n + t.repeatedRefusals, 0)} repeats` },
    // A turn that left something undone must say so; the Agent tab prints the shortfall either way.
    {
      name: 'the answer admits what was left undone',
      ok: turns.every((t) => (t.unresolved.length === 0 && t.gaps.length === 0) || declines(t.answer)),
      detail: turns.flatMap((t) => [...t.unresolved, ...t.gaps]).join('; '),
    },
  ];
  if (test.whole) checks.push({ name: 'finished: no design warning left', ok: warnings.length === 0, detail: warnings.join('; ') });
  else {
    // An edit may leave the house as it found it, not worse: a door moved must not cost another room its door.
    const known = new Set(designWarnings(before).map((w) => w.message));
    const opened = warnings.filter((w) => !known.has(w));
    checks.push({ name: 'the edit opened nothing in the house\'s checks', ok: opened.length === 0, detail: opened.join('; ') });
  }
  if (house.roofs.length > 0 || test.whole) {
    checks.push({
      name: 'roof: closed on the walls, every room covered',
      ok: house.roofs.length > 0 && roof.openSightLines === 0 && roof.uncovered === 0 && roof.intrusions === 0,
      detail: house.roofs.length === 0 ? 'no roof' : `${roof.openSightLines}/${roof.sightLines} open sight lines, ${roof.uncovered}/${roof.roomSamples} uncovered, ${roof.intrusions} hanging in`,
    });
  }
  if (test.mustDecline) checks.push({ name: 'says plainly that it was not done', ok: !!last && saysNo(last.answer), detail: last?.answer.slice(0, 200) });
  checks.push(...test.expect({ before, house, answers: turns.map((t) => t.answer) }));
  for (const c of checks) if (c.ok) delete c.detail;
  return { id: test.id, kind: test.kind, checks, passed: checks.every((c) => c.ok), turns, warnings, roof, usage };
}
