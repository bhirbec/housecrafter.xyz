# @housecrafter/agent

The agent loop the web app's Agent tab runs in the browser. Pure TypeScript, no DOM.

`runTurn({ history, messages, prompt, send })` sends the conversation and a one-line-per-object summary of the house, runs every tool call the model returns through `history.apply` (the same domain actions as the CAD panel), sends the results back — refusals included, as `{ok: false, error: {code, message, field}}` — and repeats until the model answers without tool calls, at most 12 rounds. An answer that comes right after `out_of_range`, `conflict` or `not_found` refusals is not taken yet: the loop sends one check message naming them, at most twice per turn (`MAX_CORRECTIONS`). The summary carries each wall's ends and length, each opening's wall and span and each room's walls. The whole turn is one undo step. It returns the conversation, why it stopped (`done`, `max_rounds`, `error`) and the ids the last edit selected.

`send` is the caller's: in the browser, a `POST /api/agent` with the Clerk session token (see [`api`](../../api/README.md)). The model key stays on the API.

`functionTools(actions)` turns the action registry into OpenAI function tools; `npm run export-tools` writes them to `api/src/agent-tools.json`, and the test fails when that copy drifts from the registry.

Checks: `npm test`, `npm run typecheck`.
