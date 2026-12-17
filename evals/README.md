# Housecrafter evaluation suite

Measures what the agent and the house model produce, not whether an API answered: houses are built through the real agent loop (`packages/agent`) on the real domain actions, dressed as the editor dresses them (`src/store.ts`), and checked objectively. Not shipped; a dev tool.

```sh
cd evals && npm install
npm test                                     # roof fit of every fixture and every start_from_plan plan (Vitest)
npm run fixtures -- <dir>                    # the fixture houses as save files
npm run eval -- --driver codex --out <dir>   # the agent cases, see Drivers
npm run shots -- --out <dir> <house.json>... # screenshots through web/eval.html (the editor's own scene builder)
npm run walk -- --out <dir> <house.json>...  # walk every ground-floor room through Play (web/eval-walk.html)
npm run sheet -- --out sheet.png a.png ...   # contact sheet
```

`shots` and `walk` start web's own Vite on a free port and a headless Chromium; set `EVAL_BROWSER_PROFILE` to a profile directory of your own. Run them, and long `eval` runs, under a shared lock when several jobs share the machine.

## What is checked

- **Roof fit** (`src/geometry.ts`), on the triangles both views draw: sight lines from outside and below, just over every exterior wall's outer top edge, must be stopped there (a gap between wall and roof lets them through); every room must have a roof or a room above it; nothing of the roof may hang into a room.
- **Cases** (`src/cases.ts`): five whole houses (a one-bedroom cottage, four bedrooms and two bathrooms, three bedrooms in red brick under slate with oak floors, an L with a hip roof, two storeys), three edits of a fixture house (a second window and a wider front door, then moving the kitchen door; a hip roof in grey slate and pale blue walls; a garage with a door and a chimney) and three requests that must be declined (a 5 m door, a floor material on the roof, a swimming pool). Each is scored on: every turn ending on an answer, a valid house, no refused call sent again unchanged, the answer owning what was left undone, no design warning left on a whole house, nothing newly broken by an edit, the roof fit, a plain "not done" where the request cannot be met, and the case's own expectations (room counts, materials by id, doors between named rooms, the house untouched after a refusal).

## Drivers

| Driver | What answers the loop's rounds | Cost | What a pass shows |
|---|---|---|---|
| `codex` | the local Codex CLI (`codex exec`, signed in with ChatGPT), model `gpt-5.6-luna` at low effort by default, given the API's system prompt and tools and asked for its tool calls as JSON (`--output-schema`) | none metered; the ChatGPT plan's usage | that the prompt, tools, checks and loop let *a* model finish the job. Not the runtime: another model, Codex's own instructions on top, tool calls as JSON text instead of native function calls |
| `openai` | the API's own route (`agentRoutes`) in-process, with the real key (`OPENAI_API_KEY_FILE`) and the configured model | metered; every call priced from the usage OpenAI returns into a ledger, refused before it is sent when it could take the ledger past `--cap` | the runtime, minus HTTP and Clerk |
| `replay` | the assistant messages of an earlier run (`--from <dir>`) | none | how today's house answers yesterday's calls |

Prices are in `src/drivers/openai.ts` with the date they were read; a model without one is not called.

## Results, 2026-12-17

Baseline is main at `afc63b0`, run in a scratch clone with this suite copied in. The roof check fails every baseline house that has a roof: on main the roof plane starts at wall-top height on the overhang's edge, so the slope clears the outer top of the eaves walls by overhang × tan(pitch) (0.21 m at the default 0.3 m and 35°), the gable ends are a tile triangle outside the wall, and an L or T plan gets one roof over the box around it. The same houses re-measured with this branch's roof close completely: existing saves need no change.

| Run | Driver | Cases | Checks | Failed apart from the roof | Rounds | Metered cost |
|---|---|---|---|---|---|---|
| main | codex | 0/11 | 88/109 | 10 | 36 | – |
| main, 7 cases | openai gpt-5.4-mini | 0/7 | 52/69 | 10 | 55 | $0.1995 |
| branch, first pass | codex | 9/11 | 107/109 | 2 | 39 | – |
| branch, first pass | openai gpt-5.4-mini | 7/11 | 102/109 | 7 | 65 | $0.1670 |
| branch, third pass | openai gpt-5.4-mini | 6/11 | 107/116 | 8 | 42 | $0.1377 |
| branch, third pass and a roof fix | openai gpt-5.6-luna, effort none | 6/11 | 108/116 | 8 | 41 | $0.0357 |
| branch, final | codex | 11/11 | 116/116 | 0 | 25 | – |
| branch, final | openai gpt-5.4-mini | 11/11 | 116/116 | 0 | 29 | $0.0671 |

On main the runtime model left the cottage without a bedroom and with fixtures refused, built the red-brick house with one bedroom and none of the other rooms under clay tiles, and never moved the kitchen door; Codex returned an empty reply on two empty plots, which main took as an answer. The failures that recurred on the branch before the final pass, and what answered each:

- **Wrong wall, wrong side.** Doors and windows were placed by wall id after rooms had split the walls. Doors now go `between` two rooms, windows by `roomId` and `side`, and the house list says what each wall and opening joins.
- **Plans that do not tile.** Asked for four bedrooms the model built three and said four; asked for a three-bedroom house it left out the living room and the bathroom; an L came out with one bedroom and a hall reached through the bathroom. `start_from_plan` lays out one of six checked plans in one edit, and the loop counts the bedrooms, bathrooms and storeys the prompt names.
- **Trading down.** Refused a 5 m door, gpt-5.4-mini added a 1.2 m one and said so. The loop refuses a call that brings back a figure the house refused from the prompt.
- **Materials by description.** "Grey slate", "pale blue", "oak" were unknown ids; the model searched the catalogue 22 times for oak on a roof. Materials resolve from words through tags, the search says once what fits instead, and the totals show finishes by id so a slate roof the model claims must be one.
- **Edits that broke the house.** Moving the kitchen door, the model deleted doors one after another, the bathroom's among them; another time it deleted the kitchen door and added none. `update_opening` moves a door by `between` in one call, and an edit is shown what it newly broke.
- **A taller garage lifted the roof** off the 2.7 m walls beside it. Lower outdoor walls are now carried up to the plate line.

Whole-house requests on the runtime went from 14 rounds and 22 s for the four-bedroom house on main to 2 rounds and 3 s ($0.0096), because the plan is one call.

## Runtime model

The deployed agent is OpenAI Chat Completions with `gpt-5.4-mini` (the API's default; production sets no `OPENAI_MODEL`), no reasoning effort sent, so the model's default `none` applies. It stays: with this branch it passed all 11 cases. `gpt-5.6-luna` costs about a quarter as much ($0.20 / $1.20 per million tokens against $0.75 / $4.50) but on Chat Completions it refuses function tools unless reasoning effort is `none`; so run, it scored as gpt-5.4-mini did on the code of that pass (6/11) and was not run again on the final code. It is the first thing to try if cost matters, with one pass of this suite. Model, reasoning effort and output cap are configurable (`OPENAI_MODEL`, `OPENAI_REASONING_EFFORT`, `OPENAI_MAX_OUTPUT_TOKENS`).

## Spending

Metered OpenAI spending for this work was $0.89 over 336 calls, every one in `openai-ledger.jsonl` under the ticket's artifacts, against a target of $1 and a cap of $5. Most of it went on four full runtime passes made while the failures above were being found; the final pass cost $0.07. The Codex runs (six full passes and a three-case rerun) cost nothing metered.

## Not covered

- The Agent tab end to end in a browser (Clerk session, `/api/agent` over HTTP): the runtime runs here call the same route in-process. Worth one manual request after deploying.
- Upper storeys in the walk test: it walks the ground floor only.
- Prompts outside these eleven: a house built room by room without a plan, a narrow or very large plot, rooms off the axes.
