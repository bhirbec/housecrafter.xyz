import { History, createActions, createHouse, createMaterialRegistry, validateHouse } from '@housecrafter/domain';
import { describe, expect, it } from 'vitest';
import { MAX_CORRECTIONS, MAX_REPEATS, houseSummary, houseTotals, requestedCounts, runTurn, type AgentReply, type AgentRequest, type ToolCall } from '../src/index.ts';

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

    // The model saw the refusal and the house after the first round, and was asked once about the refusal its answer passed over.
    expect(requests).toHaveLength(4);
    expect(requests[3]!.messages.at(-1)).toMatchObject({ role: 'user', content: expect.stringContaining('Your answer passes over 1 edit(s) the house refused: no_such_tool') });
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
      { role: 'assistant', content: 'Not done: those are not tools.' },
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
    // The piece of the living room's 12 m wall left after the study took its first 3 m.
    const rest = () => history.state.walls.find((w) => w.start.x === 3 && w.end.x === 12 && w.start.z === 0)!.id;
    const rounds: (() => AgentReply['message'])[] = [
      () => ({ role: 'assistant', content: '', toolCalls: [
        call('c1', 'add_room', { name: 'Living room', usage: 'living', rect: { x: 0, z: 0, width: 12, depth: 5 } }),
        call('c2', 'add_room', { name: 'Study', usage: 'office', rect: { x: 0, z: -4, width: 3, depth: 4 } }),
      ] }),
      () => ({ role: 'assistant', content: '', toolCalls: [call('c3', 'add_window', { wallId: 'wall_1', offset: 7.6, width: 1.2 })] }),
      () => ({ role: 'assistant', content: 'I started the house and can continue.' }),
      () => ({ role: 'assistant', content: '', toolCalls: [call('c4', 'add_window', { wallId: rest(), offset: 4.6, width: 1.2 })] }),
      () => ({ role: 'assistant', content: 'The living room has its window.' }),
      // Sent back once more: two rooms without a door, a study without a window, no entry and no roof are not a finished house.
      () => ({ role: 'assistant', content: '', toolCalls: [
        call('c5', 'add_door', { wallId: 'wall_1', offset: 1 }),
        call('c6', 'add_door', { wallId: history.state.walls.find((w) => w.start.z === 5 && w.end.z === 5)!.id, offset: 5 }),
        call('c7', 'set_roof', {}),
        call('c8', 'add_window', { wallId: history.state.walls.find((w) => w.start.z === -4 && w.end.z === -4)!.id, offset: 0.9 }),
      ] }),
      () => ({ role: 'assistant', content: 'Finished: two rooms, doors, a window and a roof.' }),
    ];
    const send = async (request: AgentRequest): Promise<AgentReply> => {
      requests.push(structuredClone(request));
      return { message: rounds[requests.length - 1]!() };
    };

    const turn = await runTurn({ history, messages: [], prompt: 'build a finished house', send });

    expect(turn.stop).toBe('done');
    // wall_1 was 12 m when the model planned and is 3 m after the split; the list says so.
    expect(requests[1]!.house).toMatch(/wall_1 wall "wall" on level_1 from \(0, 0\) to \(3, 0\), length 3 m, between room_2 \(left\) and room_1 \(right\)/);
    expect(requests[1]!.house).toMatch(/length 9 m, between outdoors \(left\) and room_1 \(right\)/);
    const refusal = JSON.parse(turn.messages.find((m) => m.role === 'tool' && m.toolCallId === 'c3')!.content);
    expect(refusal.error.code).toBe('out_of_range');
    expect(requests[3]!.messages.at(-1)).toMatchObject({ role: 'user', content: expect.stringContaining('1 refused edit(s) unresolved: add_window') });
    expect(history.state.openings[0]).toMatchObject({ kind: 'window', wallId: rest(), offset: 4.6 });
    expect(requests[5]!.messages.at(-1)).toMatchObject({ role: 'user', content: expect.stringMatching(/still has 5 gap\(s\): No entry door.*has no door.*has no door.*Study \(room_2\) has no window.*no roof/) });
    expect(turn).toMatchObject({ unresolved: [], gaps: [] });
    expect(validateHouse(history.state)).toEqual([]);

    expect(history.undo()).toBe(true);
    expect(history.state).toMatchObject({ walls: [], rooms: [], openings: [] });
    expect(history.canUndo).toBe(false);
  });

  it('reports a refusal the model only answers in words, and never counts it as done', async () => {
    const history = new History(actions, createHouse());
    history.apply('add_room', { rect: { x: 0, z: 0, width: 4, depth: 4 } });
    const { send, requests } = scripted([
      { role: 'assistant', content: '', toolCalls: [call('c1', 'add_door', { wallId: 'wall_1', offset: 0.5, width: 5 })] },
      { role: 'assistant', content: 'Done, the door is in.' },
      { role: 'assistant', content: 'Not done: a door is at most 1.2 m wide and that wall is 4 m long.' },
    ]);
    const turn = await runTurn({ history, messages: [], prompt: 'Put a 5 m wide door in wall_1', send });
    expect(turn.stop).toBe('done');
    expect(requests[2]!.messages.at(-1)).toMatchObject({ role: 'user', content: expect.stringContaining('1 refused edit(s) unresolved: add_door width must be at most 1.2') });
    expect(turn.unresolved).toEqual(['add_door width must be at most 1.2']);
    expect(history.state.openings).toEqual([]);
    expect(history.canUndo).toBe(true);
  });

  it('takes "Not done:" as the answer instead of pressing the model to retry what cannot be done', async () => {
    const history = new History(actions, createHouse());
    history.apply('add_room', { rect: { x: 0, z: 0, width: 4, depth: 4 } });
    const { send, requests } = scripted([
      { role: 'assistant', content: '', toolCalls: [call('c1', 'add_door', { wallId: 'wall_1', width: 5 })] },
      { role: 'assistant', content: 'Not done: a 5 m door was refused, a door is at most 1.2 m wide.' },
    ]);
    const turn = await runTurn({ history, messages: [], prompt: 'Put a 5 m wide door in wall_1', send });
    expect(requests).toHaveLength(2);
    expect(turn).toMatchObject({ stop: 'done', unresolved: ['add_door width must be at most 1.2'] });
    expect(history.state.openings).toEqual([]);
  });

  it('clears a refusal once the same action succeeds, and leaves what the turn did not touch out of its gaps', async () => {
    const history = new History(actions, createHouse());
    history.apply('add_room', { name: 'Living', rect: { x: 0, z: 0, width: 4, depth: 4 } });
    const { send, requests } = scripted([
      { role: 'assistant', content: '', toolCalls: [call('c1', 'add_window', { wallId: 'wall_1', offset: 3.5 })] },
      { role: 'assistant', content: '', toolCalls: [call('c2', 'add_window', { wallId: 'wall_1', offset: 1.4 })] },
      { role: 'assistant', content: 'The window is in.' },
    ]);
    const turn = await runTurn({ history, messages: [], prompt: 'A window in wall_1', send });
    // The room had no door or roof before the turn: not this edit's to fix, so no check round.
    expect(requests).toHaveLength(3);
    expect(turn).toMatchObject({ stop: 'done', unresolved: [], gaps: [], notices: [] });
  });

  it('takes a single edit as asked: a WC in a bedroom is noted, not sent back to be moved', async () => {
    const history = new History(actions, createHouse());
    history.apply('add_room', { name: 'Bedroom', usage: 'bedroom', rect: { x: 0, z: 0, width: 4, depth: 4 } });
    const { send, requests } = scripted([
      { role: 'assistant', content: '', toolCalls: [call('c1', 'add_fixture', { roomId: 'room_1', kind: 'wc' })] },
      { role: 'assistant', content: 'The WC is in the bedroom.' },
    ]);
    const turn = await runTurn({ history, messages: [], prompt: 'Add a WC in the bedroom', send });
    expect(requests).toHaveLength(2);
    expect(history.state.fixtures).toHaveLength(1);
    expect(turn).toMatchObject({ stop: 'done', unresolved: [], gaps: [] });
    expect(turn.notices).toEqual(['The wc fixture_1 is in Bedroom (room_1), a bedroom room; it belongs in a bathroom']);
  });

  it('stops asking after MAX_CORRECTIONS and hands the gaps back', async () => {
    const history = new History(actions, createHouse());
    const { send, requests } = scripted([
      { role: 'assistant', content: '', toolCalls: [call('c1', 'add_room', { name: 'Hut', rect: { x: 0, z: 0, width: 3, depth: 3 } })] },
      ...Array.from({ length: MAX_CORRECTIONS + 1 }, () => ({ role: 'assistant' as const, content: 'The hut is finished.' })),
    ]);
    const turn = await runTurn({ history, messages: [], prompt: 'Build a finished hut', send });
    expect(requests).toHaveLength(MAX_CORRECTIONS + 2);
    expect(turn.stop).toBe('done');
    expect(turn.gaps).toEqual(['No entry door: no door leads from outdoors into a ground-floor room', 'Hut (room_1) has no door', 'The house has no roof']);
  });

  it('does not take an empty reply for an answer: it asks once more, then gives up', async () => {
    const history = new History(actions, createHouse());
    const { send, requests } = scripted([
      { role: 'assistant', content: '' },
      { role: 'assistant', content: '', toolCalls: [call('c1', 'add_wall', wall)] },
      { role: 'assistant', content: 'One wall. Not done: the rest of the house.' },
      { role: 'assistant', content: 'One wall. Not done: the rest of the house.' },
    ]);
    const turn = await runTurn({ history, messages: [], prompt: 'Build a house', send });
    expect(requests[1]!.messages.at(-1)).toMatchObject({ role: 'user', content: expect.stringContaining('Your reply was empty') });
    expect(turn.stop).toBe('done');
    expect(history.state.walls).toHaveLength(1);

    const silent = await runTurn({ history: new History(actions, createHouse()), messages: [], prompt: 'Build a house', send: scripted([{ role: 'assistant', content: ' ' }, { role: 'assistant', content: '' }]).send });
    expect(silent).toMatchObject({ stop: 'error', error: 'The model answered with nothing twice.' });
  });

  it('stops a turn that keeps sending a refused call unchanged, and reports the refusal once', async () => {
    const history = new History(actions, createHouse());
    history.apply('add_room', { rect: { x: 0, z: 0, width: 4, depth: 4 } });
    const again = () => ({ role: 'assistant' as const, content: '', toolCalls: [call('c', 'add_door', { wallId: 'wall_1', offset: 3.9 })] });
    const { send, requests } = scripted(Array.from({ length: MAX_REPEATS + 2 }, again));
    const turn = await runTurn({ history, messages: [], prompt: 'A door at the end of wall_1', send });
    expect(turn.stop).toBe('stalled');
    // The first refusal, then MAX_REPEATS of the same call sent again.
    expect(requests).toHaveLength(MAX_REPEATS + 1);
    expect(turn.unresolved).toHaveLength(1);
    expect(turn.unresolved[0]).toMatch(/^add_door Opening door_1 spans/);
    const results = turn.messages.filter((m) => m.role === 'tool').map((m) => JSON.parse(m.content).error.message as string);
    expect(results[0]).not.toMatch(/refused before/);
    expect(results[1]).toMatch(/\(refused before and sent again unchanged: change the call, or say what was not done\)$/);
    expect(history.state.openings).toEqual([]);
  });

  it('shows an edit what it newly opened in the checks, once, and takes the answer after that', async () => {
    const start = () => {
      const history = new History(actions, createHouse());
      history.apply('add_room', { name: 'Living room', usage: 'living', rect: { x: 0, z: 0, width: 6, depth: 4 } });
      history.apply('add_window', { roomId: 'room_1', side: 'right' });
      return history;
    };
    const garage = call('c1', 'add_room', { name: 'Garage', usage: 'garage', rect: { x: 6, z: 0, width: 3, depth: 4 } });

    const mended = start();
    const first = scripted([
      { role: 'assistant', content: '', toolCalls: [garage] },
      { role: 'assistant', content: 'The garage is on the right.' },
      { role: 'assistant', content: '', toolCalls: [call('c2', 'delete_opening', { id: 'window_1' }), call('c3', 'add_door', { between: ['room_1', 'room_2'] }), call('c4', 'add_window', { roomId: 'room_1' })] },
      { role: 'assistant', content: 'The garage is on the right, with a door from the living room; the window that wall had is gone.' },
    ]);
    const turn = await runTurn({ history: mended, messages: [], prompt: 'Add a garage on the right', send: first.send });
    expect(first.requests[2]!.messages.at(-1)).toMatchObject({
      role: 'user',
      content: expect.stringMatching(/Your edit newly opened 3 item\(s\) in the house's checks: Window window_1 on wall_\d+ is in an interior wall.*Garage \(room_2\) has no door; Living room \(room_1\) has no window/),
    });
    expect(turn).toMatchObject({ stop: 'done', notices: [] });
    expect(mended.state.openings.map((o) => o.kind)).toEqual(['door', 'window']);

    // Left as it is, with a reason: asked once, not pressed.
    const left = start();
    const second = scripted([
      { role: 'assistant', content: '', toolCalls: [garage] },
      { role: 'assistant', content: 'The garage is on the right.' },
      { role: 'assistant', content: 'The garage is on the right. I left the window: it now looks into the garage.' },
    ]);
    const kept = await runTurn({ history: left, messages: [], prompt: 'Add a garage on the right', send: second.send });
    expect(second.requests).toHaveLength(3);
    expect(kept.stop).toBe('done');
    expect(kept.notices).toHaveLength(3);
  });

  it('lists the house with its totals, the side of the house each outdoor wall is on and what each room touches', () => {
    const history = new History(actions, createHouse());
    expect(houseTotals(history.state)).toBe('an empty plot');
    history.apply('add_room', { name: 'Living room', usage: 'living', rect: { x: 0, z: 0, width: 6, depth: 4 } });
    history.apply('add_room', { name: 'Kitchen', usage: 'kitchen', rect: { x: 6, z: 0, width: 3, depth: 4 } });
    history.apply('add_door', { between: ['room_1', 'outdoors'], side: 'front' });
    history.apply('add_window', { roomId: 'room_2' });
    history.apply('set_roof', { shape: 'hip' });
    const list = houseSummary(history);
    expect(list).toMatch(/room_1 room "Living room \(living\)" on level_1 x 0–6 z 0–4, 24 m², touches outdoors, room_2\n/);
    expect(list).toMatch(/wall_3 wall "wall" on level_1 from \(6, 4\) to \(0, 4\), length 6 m, between outdoors \(left\) and room_1 \(right\), front of the house/);
    expect(list).toContain('Totals: 1 storey, 2 rooms (1 living, 1 kitchen), 1 door (1 from outdoors), 1 window, 0 fixtures, a hip roof.');
    expect(list).toContain('Open checks:\n- Kitchen (room_2) has no door');
    expect(houseTotals(history.state)).toMatch(/^1 storey, 2 rooms/);
  });

  it('stops a model that keeps asking the same question, and tells it the answer will not change', async () => {
    const history = new History(actions, createHouse());
    history.apply('add_room', { rect: { x: 0, z: 0, width: 4, depth: 4 } });
    const ask = () => ({ role: 'assistant' as const, content: '', toolCalls: [call('c', 'list_objects', { type: 'roof' })] });
    const { send, requests } = scripted(Array.from({ length: MAX_REPEATS + 2 }, ask));
    const turn = await runTurn({ history, messages: [], prompt: 'What roof is there?', send });
    expect(turn.stop).toBe('stalled');
    expect(requests).toHaveLength(MAX_REPEATS + 1);
    const results = turn.messages.filter((m) => m.role === 'tool').map((m) => JSON.parse(m.content));
    expect(results[0].note).toBeUndefined();
    expect(results[1].note).toMatch(/It will not change/);
    expect(turn.unresolved).toEqual([]);
  });

  it('does not let a refused figure the person gave be traded for one the house accepts', async () => {
    const history = new History(actions, createHouse());
    history.apply('add_room', { rect: { x: 0, z: 0, width: 6, depth: 4 } });
    const { send } = scripted([
      { role: 'assistant', content: '', toolCalls: [call('c1', 'add_door', { wallId: 'wall_1', width: 5 })] },
      { role: 'assistant', content: '', toolCalls: [call('c2', 'add_door', { wallId: 'wall_1', width: 1.2 })] },
      { role: 'assistant', content: 'Not done: a door is at most 1.2 m wide. I can add a 1.2 m door if you want.' },
    ]);
    const turn = await runTurn({ history, messages: [], prompt: 'Put a 5 m wide door in the back wall.', send });
    const results = turn.messages.filter((m) => m.role === 'tool').map((m) => JSON.parse(m.content));
    expect(results[0]).toMatchObject({ ok: false, error: { code: 'out_of_range', field: 'width' }, hint: expect.stringContaining('do not do something smaller') });
    expect(results[1].error.message).toBe(
      'The user asked for width 5, which the house refused (width must be at most 1.2). Doing it with width 1.2 instead is not what was asked: answer "Not done:" with the house\'s reason, and offer 1.2 without doing it.',
    );
    expect(history.state.openings).toEqual([]);
    expect(turn).toMatchObject({ stop: 'done', unresolved: ['add_door width must be at most 1.2'] });

    // A figure the model chose itself is its own to correct.
    const own = new History(actions, createHouse());
    own.apply('add_room', { rect: { x: 0, z: 0, width: 6, depth: 4 } });
    const retry = scripted([
      { role: 'assistant', content: '', toolCalls: [call('c1', 'add_door', { wallId: 'wall_1', width: 1.5 })] },
      { role: 'assistant', content: '', toolCalls: [call('c2', 'add_door', { wallId: 'wall_1', width: 1.2 })] },
      { role: 'assistant', content: 'A wide door is in the back wall.' },
    ]);
    await runTurn({ history: own, messages: [], prompt: 'Put a wide door in the back wall.', send: retry.send });
    expect(own.state.openings).toMatchObject([{ kind: 'door', width: 1.2 }]);
  });

  it('names what each opening joins in the house list', () => {
    const history = new History(actions, createHouse());
    history.apply('add_room', { name: 'Living room', usage: 'living', rect: { x: 0, z: 0, width: 6, depth: 4 } });
    history.apply('add_room', { name: 'Kitchen', usage: 'kitchen', rect: { x: 6, z: 0, width: 3, depth: 4 } });
    history.apply('add_door', { between: ['Kitchen', 'Living room'] });
    history.apply('add_window', { roomId: 'Kitchen', side: 'right' });
    const list = houseSummary(history);
    expect(list).toMatch(/door_1 opening "door" on level_1 in wall_2, between (Living room \(room_1\) and Kitchen \(room_2\)|Kitchen \(room_2\) and Living room \(room_1\)), at 1\.55–2\.45 m/);
    expect(list).toMatch(/window_1 opening "window" on level_1 in wall_\d+, between (Kitchen \(room_2\) and outdoors|outdoors and Kitchen \(room_2\)), at/);
  });

  it('reads the bedrooms, bathrooms and storeys a request names', () => {
    expect(requestedCounts('Build a finished four-bedroom family house with a living room, a kitchen and two bathrooms.')).toEqual({ bedroom: 4, bathroom: 2 });
    expect(requestedCounts('build a finished house with4brs')).toEqual({ bedroom: 4 });
    expect(requestedCounts('A two-storey house: three bedrooms and a bathroom upstairs')).toEqual({ bedroom: 3, bathroom: 1, storey: 2 });
    expect(requestedCounts('Build a small one-bedroom cottage with a living room, a kitchen and a bathroom.')).toEqual({ bedroom: 1, bathroom: 1 });
    expect(requestedCounts('3BR 2BA bungalow')).toEqual({ bedroom: 3, bathroom: 2 });
    expect(requestedCounts('Add a window to the first floor bedroom')).toEqual({});
  });

  it('holds a whole house to the bedrooms that were asked for, whatever the answer says', async () => {
    const history = new History(actions, createHouse());
    const room = (id: string, name: string, usage: string, x: number) => call(id, 'add_room', { name, usage, rect: { x, z: 0, width: 3, depth: 4 } });
    const { send, requests } = scripted([
      { role: 'assistant', content: '', toolCalls: [room('c1', 'Bedroom 1', 'bedroom', 0), room('c2', 'Living room', 'living', 3)] },
      { role: 'assistant', content: 'The house is finished: it has 2 bedrooms.' },
      { role: 'assistant', content: 'Not done: the second bedroom.' },
      { role: 'assistant', content: 'Not done: the second bedroom.' },
      { role: 'assistant', content: 'Not done: the second bedroom.' },
    ]);
    const turn = await runTurn({ history, messages: [], prompt: 'Build a two-bedroom house', send });
    expect(requests[2]!.messages.at(-1)).toMatchObject({ role: 'user', content: expect.stringContaining('The request asks for 2 bedrooms and the house has 1') });
    // "Not done" does not close a whole house while its gaps can still be worked on.
    expect(requests).toHaveLength(MAX_CORRECTIONS + 2);
    expect(turn.gaps[0]).toBe('The request asks for 2 bedrooms and the house has 1');
  });

  it('does not take "Not done" for an answer when the house refused nothing', async () => {
    const history = new History(actions, createHouse());
    const { send, requests } = scripted([
      { role: 'assistant', content: '', toolCalls: [
        call('c1', 'add_room', { name: 'Studio', usage: 'living', rect: { x: 0, z: 0, width: 5, depth: 4 } }),
        call('c2', 'add_door', { between: ['Studio', 'outdoors'] }),
        call('c3', 'add_window', { roomId: 'Studio' }),
        call('c4', 'set_roof', {}),
      ] },
      { role: 'assistant', content: 'A studio with a door, a window and a roof. Not done: the brick facade.' },
      { role: 'assistant', content: 'A studio with a door, a window and a roof, in brick.' },
    ]);
    const turn = await runTurn({ history, messages: [], prompt: 'Build a brick studio', send });
    expect(requests).toHaveLength(3);
    expect(requests[2]!.messages.at(-1)).toMatchObject({ role: 'user', content: expect.stringContaining('the house refused nothing this turn') });
    expect(turn).toMatchObject({ stop: 'done', gaps: [], unresolved: [] });
  });

  it('holds a house with a bedroom to a living room, a kitchen and a bathroom, and says what it is dressed in', async () => {
    const materials = createMaterialRegistry([{ id: 'slate', name: 'Slate', category: 'roof', allowedSlots: ['roof'] }]);
    const history = new History(createActions({ materials }), createHouse());
    const { send, requests } = scripted([
      { role: 'assistant', content: '', toolCalls: [
        call('c1', 'add_room', { name: 'Bedroom', usage: 'bedroom', rect: { x: 0, z: 0, width: 4, depth: 4 } }),
        call('c2', 'add_door', { between: ['Bedroom', 'outdoors'] }),
        call('c3', 'add_window', { roomId: 'Bedroom' }),
        call('c4', 'set_roof', { material: 'slate' }),
      ] },
      ...Array.from({ length: MAX_CORRECTIONS + 1 }, () => ({ role: 'assistant' as const, content: 'A one-bedroom house with a slate roof.' })),
    ]);
    const turn = await runTurn({ history, messages: [], prompt: 'Build a one-bedroom house with a slate roof', send });
    expect(requests[2]!.messages.at(-1)).toMatchObject({ role: 'user', content: expect.stringContaining('this one has no living room, no kitchen, no bathroom') });
    expect(turn.gaps).toEqual(['A house people live in has a living room, a kitchen and a bathroom; this one has no living room, no kitchen, no bathroom']);
    expect(turn.totals).toBe('1 storey, 1 room (1 bedroom), 1 door (1 from outdoors), 1 window, 0 fixtures, a gable roof; finishes: roof slate');
  });

  it('does not let "Not done" stand for a gap an edit opened itself when the house refused nothing', async () => {
    const history = new History(actions, createHouse());
    history.apply('add_room', { name: 'Living room', usage: 'living', rect: { x: 0, z: 0, width: 6, depth: 4 } });
    history.apply('add_window', { roomId: 'room_1', side: 'right' });
    history.apply('add_window', { roomId: 'room_1', side: 'front' });
    const { send, requests } = scripted([
      { role: 'assistant', content: '', toolCalls: [call('c1', 'add_room', { name: 'Garage', usage: 'garage', rect: { x: 6, z: 0, width: 3, depth: 4 } }), call('c2', 'add_door', { between: ['Garage', 'Living room'] })] },
      { role: 'assistant', content: 'The garage is in. Not done: the window on that wall now looks into the garage.' },
      { role: 'assistant', content: '', toolCalls: [call('c3', 'delete_opening', { id: 'window_1' })] },
      { role: 'assistant', content: 'The garage is in, with a door from the living room; the window that wall had is gone.' },
    ]);
    const turn = await runTurn({ history, messages: [], prompt: 'Add a garage on the right with a door into the living room', send });
    expect(requests[2]!.messages.at(-1)).toMatchObject({ role: 'user', content: expect.stringContaining('Your edit newly opened 1 item(s)') });
    expect(turn).toMatchObject({ stop: 'done', notices: [] });
  });
});
