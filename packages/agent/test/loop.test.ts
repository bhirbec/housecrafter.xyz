import { History, createActions, createHouse } from '@housecrafter/domain';
import { describe, expect, it } from 'vitest';
import { runTurn, type AgentReply, type AgentRequest, type ToolCall } from '../src/index.ts';

const actions = createActions();

/** A test-only model: answers each round with the next scripted message and keeps what it was sent. */
function scripted(replies: AgentReply['message'][]) {
  const requests: AgentRequest[] = [];
  const send = async (request: AgentRequest): Promise<AgentReply> => {
    requests.push(structuredClone(request));
    const message = replies.shift();
    if (!message) throw new Error('script exhausted');
    return { message };
  };
  return { send, requests };
}

const call = (id: string, name: string, input: unknown): ToolCall => ({ id, name, input });
const wall = { start: { x: 0, z: 0 }, end: { x: 4, z: 0 } };

describe('runTurn', () => {
  it('runs tool calls through the registry, returns refusals to the model and undoes the turn in one step', async () => {
    const history = new History(actions, createHouse());
    const { send, requests } = scripted([
      { role: 'assistant', content: '', toolCalls: [call('c1', 'add_wall', wall), call('c2', 'add_wall', { start: { x: 0, z: 0 } })] },
      { role: 'assistant', content: '', toolCalls: [call('c3', 'add_wall', { start: { x: 4, z: 0 }, end: { x: 4, z: 3 } }), call('c4', 'no_such_tool', {})] },
      { role: 'assistant', content: 'Two walls added.' },
    ]);

    const turn = await runTurn({ history, messages: [], prompt: 'Two walls please', send });

    expect(turn.stop).toBe('done');
    expect(history.state.walls).toHaveLength(2);
    expect(turn.select).toEqual([history.state.walls[1]!.id]);
    const tools = turn.messages.filter((m) => m.role === 'tool').map((m) => JSON.parse(m.content));
    expect(tools.map((t) => t.ok)).toEqual([true, false, true, false]);
    expect(tools[1].error.code).toBe('invalid_input');
    expect(tools[3].error.code).toBe('unsupported');

    // The model saw the refusal and the house after the first round.
    expect(requests).toHaveLength(3);
    expect(requests[1]!.messages.at(-1)).toMatchObject({ role: 'tool', toolCallId: 'c2' });
    expect(requests[1]!.house).toContain('wall_');
    expect(turn.messages.at(-1)).toEqual({ role: 'assistant', content: 'Two walls added.' });

    expect(history.undo()).toBe(true);
    expect(history.state.walls).toHaveLength(0);
    expect(history.canUndo).toBe(false);
  });

  it('keeps tool names that are not actions from reaching Object.prototype', async () => {
    const history = new History(actions, createHouse());
    const { send } = scripted([
      { role: 'assistant', content: '', toolCalls: [call('c1', 'constructor', {}), call('c2', '__proto__', {})] },
      { role: 'assistant', content: 'Sorry.' },
    ]);
    const turn = await runTurn({ history, messages: [], prompt: 'x', send });
    expect(turn.stop).toBe('done');
    const results = turn.messages.filter((m) => m.role === 'tool').map((m) => JSON.parse(m.content));
    expect(results.every((r) => r.ok === false && r.error.code === 'unsupported')).toBe(true);
  });

  it('stops after the round cap and still groups the edits', async () => {
    const history = new History(actions, createHouse());
    const rounds = [0, 1, 2].map((i) => ({
      role: 'assistant' as const,
      content: '',
      toolCalls: [call(`c${i}`, 'add_wall', { start: { x: 0, z: i }, end: { x: 3, z: i } })],
    }));
    const turn = await runTurn({ history, messages: [], prompt: 'walls', send: scripted(rounds).send, maxRounds: 2 });
    expect(turn.stop).toBe('max_rounds');
    expect(history.state.walls).toHaveLength(2);
    history.undo();
    expect(history.state.walls).toHaveLength(0);
  });

  it('reports a failed send with the transcript and keeps the edits made so far', async () => {
    const history = new History(actions, createHouse());
    const turn = await runTurn({
      history,
      messages: [],
      prompt: 'wall',
      send: scripted([{ role: 'assistant', content: '', toolCalls: [call('c1', 'add_wall', wall)] }]).send,
    });
    expect(turn).toMatchObject({ stop: 'error', error: 'script exhausted' });
    expect(turn.messages).toHaveLength(3);
    expect(history.state.walls).toHaveLength(1);
  });
});
