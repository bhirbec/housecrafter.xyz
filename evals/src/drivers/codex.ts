// Answers the agent loop's rounds with the local Codex CLI (`codex exec`, signed in with ChatGPT), so
// the loop, the system prompt, the tool schemas and the house's own validation can be exercised
// without the application's metered API key. It is not the runtime: another model, Codex's own
// system prompt on top of ours, and tool calls asked for as JSON text instead of native function
// calls. A pass here does not show the deployed agent passes.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AgentReply, AgentRequest, ToolCall } from '@housecrafter/agent';
import tools from '../../../api/src/agent-tools.json' with { type: 'json' };
import { parseBody } from '../../../api/src/agent.ts';
import type { Driver, RoundUsage } from './types.ts';

const REPLY_SCHEMA = {
  type: 'object',
  properties: {
    content: { type: 'string' },
    tool_calls: {
      type: 'array',
      items: {
        type: 'object',
        properties: { name: { type: 'string' }, arguments: { type: 'string' } },
        required: ['name', 'arguments'],
        additionalProperties: false,
      },
    },
  },
  required: ['content', 'tool_calls'],
  additionalProperties: false,
};

const PREAMBLE = `You are standing in for the model behind a tool-calling chat API, so that an application's agent can be tested. Do not run commands, read files or use any tool of your own; everything you need is below.
Reply with one JSON object: {"content": string, "tool_calls": [{"name": string, "arguments": string}]}. To call the application's tools, list the calls in tool_calls, each "arguments" a JSON object written as a string that follows that tool's parameters schema; "content" may then be empty. When you have nothing more to call, put your answer to the user in "content" and leave tool_calls empty. Tool results come back as [tool] messages in the next round.`;

type Wire = { role: string; content?: string | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[]; tool_call_id?: string };

function render(request: AgentRequest): string {
  const parsed = parseBody(request);
  if (typeof parsed === 'string') throw new Error(parsed);
  const lines = [PREAMBLE, '', '# Tools', JSON.stringify(tools.map((t) => t.function)), '', '# Conversation'];
  for (const m of parsed.messages as Wire[]) {
    if (m.role === 'tool') lines.push(`[tool ${m.tool_call_id}]`, m.content ?? '');
    else {
      lines.push(`[${m.role}]`, m.content ?? '');
      if (m.tool_calls?.length) lines.push(`tool_calls: ${JSON.stringify(m.tool_calls.map((c) => ({ id: c.id, name: c.function.name, arguments: c.function.arguments })))}`);
    }
  }
  return lines.join('\n');
}

function exec(args: string[], input: string, cwd: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn('codex', args, { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', reject);
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(out);
      else reject(new Error(`codex exec exited ${code}: ${err.split('\n').filter((l) => /error/i.test(l)).slice(-2).join(' | ').slice(0, 400)}`));
    });
    child.stdin.end(input);
  });
}

export function codexDriver(options: { model: string; effort: string }): Driver {
  const dir = mkdtempSync(join(tmpdir(), 'housecrafter-codex-'));
  const schema = join(dir, 'reply.schema.json');
  writeFileSync(schema, JSON.stringify(REPLY_SCHEMA));
  const rounds: RoundUsage[] = [];
  let n = 0;
  const once = async (request: AgentRequest): Promise<AgentReply> => {
    const round = ++n;
    const out = join(dir, `reply-${round}.json`);
    const events = await exec(
      // No user config: its MCP servers and plugins are not part of the test. Read-only sandbox, nothing kept.
      ['exec', '--ignore-user-config', '--skip-git-repo-check', '--ephemeral', '-s', 'read-only', '-m', options.model, '-c', `model_reasoning_effort="${options.effort}"`, '--output-schema', schema, '-o', out, '--json', '-'],
      render(request),
      dir,
      240_000,
    );
    const usage = events
      .split('\n')
      .flatMap((line) => {
        try {
          const e = JSON.parse(line) as { type?: string; usage?: { input_tokens?: number; cached_input_tokens?: number; output_tokens?: number } };
          return e.type === 'turn.completed' && e.usage ? [e.usage] : [];
        } catch {
          return [];
        }
      })
      .at(-1);
    rounds.push({ inputTokens: usage?.input_tokens ?? 0, cachedTokens: usage?.cached_input_tokens ?? 0, outputTokens: usage?.output_tokens ?? 0, usd: 0 });
    const reply = JSON.parse(readFileSync(out, 'utf8')) as { content: string; tool_calls: { name: string; arguments: string }[] };
    const toolCalls: ToolCall[] = reply.tool_calls.map((c, i) => {
      let input: unknown = c.arguments;
      try {
        input = JSON.parse(c.arguments);
      } catch {
        // Left as the string it was: the loop hands the house a malformed call, as it would the API's.
      }
      return { id: `call_${round}_${i}`, name: c.name, input };
    });
    return { message: { role: 'assistant', content: reply.content, ...(toolCalls.length ? { toolCalls } : {}) } };
  };
  return {
    label: `codex:${options.model}/${options.effort}`,
    rounds,
    // One retry: a CLI start that fails on the network or a rate limit is not the agent's failure.
    send: async (request) => {
      try {
        return await once(request);
      } catch (error) {
        await new Promise((r) => setTimeout(r, 5000));
        return once(request).catch(() => Promise.reject(error));
      }
    },
  };
}
