import { History, createActions, createHouse, validateHouse } from '@housecrafter/domain';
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

  it('sends the model back to a window refused on a split wall instead of taking "I can continue"', async () => {
    const history = new History(actions, createHouse());
    const requests: AgentRequest[] = [];
    // The piece of the living room's 12 m wall left after the bedroom took its first 3 m.
    const rest = () => history.state.walls.find((w) => w.start.x === 3 && w.end.x === 12 && w.start.z === 0)!.id;
    const rounds: (() => AgentReply['message'])[] = [
      () => ({ role: 'assistant', content: '', toolCalls: [
        call('c1', 'add_room', { name: 'Living room', usage: 'living', rect: { x: 0, z: 0, width: 12, depth: 5 } }),
        call('c2', 'add_room', { name: 'Bedroom 1', usage: 'bedroom', rect: { x: 0, z: -4, width: 3, depth: 4 } }),
      ] }),
      () => ({ role: 'assistant', content: '', toolCalls: [call('c3', 'add_window', { wallId: 'wall_1', offset: 7.6, width: 1.2 })] }),
      () => ({ role: 'assistant', content: 'I started the house and can continue.' }),
      () => ({ role: 'assistant', content: '', toolCalls: [call('c4', 'add_window', { wallId: rest(), offset: 4.6, width: 1.2 })] }),
      () => ({ role: 'assistant', content: 'The living room has its window.' }),
    ];
    const send = async (request: AgentRequest): Promise<AgentReply> => {
      requests.push(structuredClone(request));
      return { message: rounds[requests.length - 1]!() };
    };

    const turn = await runTurn({ history, messages: [], prompt: 'build a finished house', send });

    expect(turn.stop).toBe('done');
    // wall_1 was 12 m when the model planned and is 3 m after the split; the list says so.
    expect(requests[1]!.house).toMatch(/wall_1 wall "wall" on level_1 from \(0, 0\) to \(3, 0\), length 3 m/);
    const refusal = JSON.parse(turn.messages.find((m) => m.role === 'tool' && m.toolCallId === 'c3')!.content);
    expect(refusal.error.code).toBe('out_of_range');
    expect(requests[3]!.messages.at(-1)).toMatchObject({ role: 'user', content: expect.stringContaining('1 refused edit(s) unresolved: add_window') });
    expect(history.state.openings).toMatchObject([{ kind: 'window', wallId: rest(), offset: 4.6 }]);
    expect(validateHouse(history.state)).toEqual([]);

    expect(history.undo()).toBe(true);
    expect(history.state).toMatchObject({ walls: [], rooms: [], openings: [] });
    expect(history.canUndo).toBe(false);
  });
});
