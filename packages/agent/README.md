# @housecrafter/agent

The agent loop the web app's Agent tab runs in the browser. Pure TypeScript, no DOM.

`runTurn({ history, messages, prompt, send })` sends the conversation and a one-line-per-object summary of the house, runs every tool call the model returns through `history.apply` (the same domain actions as the CAD panel), sends the results back — refusals included, as `{ok: false, error: {code, message, field}}` — and repeats until the model answers without tool calls, at most 24 rounds. The whole turn is one undo step.

The summary carries each wall's ends, length, the rooms on its two sides and, outdoors, the side of the house it is on; each opening's wall, the two places it joins and its span; each room's extent, area and what it touches; then `Totals` (rooms by use, doors, windows, fixtures, roof, and the roof, facade and floor materials by id, from `houseTotals`) and under "Open checks" what the house still lacks.

An answer is not always taken as it comes, at most `MAX_CORRECTIONS` (3) times per turn:
- after refusals that no later call of the same action made good, the loop names them and sends the model back to retry or to say "Not done";
- on a whole-house request (an empty house, or "finished", "complete", "whole", "entire" in the prompt) it is sent back to the gaps its edits left, "Not done" or not: a room with no door, no entry, fewer bedrooms, bathrooms or storeys than the prompt names (`requestedCounts`), a house with bedrooms but no living room, kitchen or bathroom; and once to a "Not done" when the house refused nothing;
- on a single edit, it is shown once what the edit newly broke (a window left between two rooms, a room with no door) to mend or own; what was asked for, a WC in a bedroom, is only noted.

Each refused call gets, on a limit of the house (`out_of_range`, `unsupported`), a hint not to do something smaller instead. A call that brings back a figure from the prompt the house refused (a 5 m door made 1.2 m) is refused by the loop itself. The same call sent again unchanged is answered as such, and `MAX_REPEATS` (3) of them stop the turn. An empty reply is asked about once, then ends the turn as an error.

The result says why the turn stopped (`done`, `max_rounds`, `stalled`, `error`), the ids the last edit selected, `unresolved` (refusals nothing made good, whatever the model says), `gaps` (left after a whole-house request), `notices` (what a single edit newly opened in the checks) and `totals`.

`send` is the caller's: in the browser, a `POST /api/agent` with the Clerk session token (see [`api`](../../api/README.md)). The model key stays on the API.

`functionTools(actions)` turns the action registry into OpenAI function tools; `npm run export-tools` writes them to `api/src/agent-tools.json`, and the test fails when that copy drifts from the registry.

Checks: `npm test`, `npm run typecheck`.
