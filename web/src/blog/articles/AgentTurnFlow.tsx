import { Mermaid } from "../Mermaid";

const TURN = `sequenceDiagram
  actor P as You
  participant T as Agent tab (browser)
  participant S as House store (domain actions)
  participant A as API: POST /api/agent
  participant M as OpenAI Chat Completions
  P->>T: types a request
  loop each round, at most 12
    T->>A: conversation + house summary, Clerk token
    A->>A: verify token, rate limit, check body
    A->>M: system prompt + 26 tools + conversation
    M-->>A: text and/or tool calls
    A-->>T: assistant message
    alt the message has tool calls
      T->>S: apply(name, input), once per call
      S-->>T: ok + changes, or refused: code, message
      Note over T,S: drawn, saved and undoable like a manual edit
    else no tool calls
      T-->>P: the agent's answer
    end
  end`;

export function AgentTurnFlow() {
  return (
    <>
      <p>
        The Agent tab sits next to the Objects tab in the editor's right panel. You type “add a 4 by 3 kitchen next to the
        living room”, and the house changes through exactly the actions the manual panel uses. This article follows one turn,
        from the request to the answer.
      </p>

      <h2>The loop runs in the browser</h2>
      <p>
        The house state lives in the browser, so that is where the tools run. The API never sees the house as data: it only
        relays the conversation to the model, with the key it keeps to itself. The loop is <code>runTurn</code> in{" "}
        <code>packages/agent</code>, pure TypeScript with no DOM; the web app wraps it in <code>web/src/agent/</code>.
      </p>
      <Mermaid source={TURN} caption="One agent turn: the model proposes calls, the browser runs them, the results go back." />

      <h2>One round</h2>
      <ol>
        <li>
          The browser sends <code>POST /api/agent</code> with the Clerk session token from <code>getToken()</code>. The body
          is the conversation so far, a summary of the house with one line per object (<code>id type "label" on level</code>,
          rebuilt from the current state each round) and the current selection.
        </li>
        <li>
          The API checks the token, the per-account limit and the body, then calls OpenAI Chat Completions with a system
          prompt, the house summary and the 26 domain actions as function tools. The model defaults to{" "}
          <code>gpt-5.4-mini</code> and can be changed with <code>OPENAI_MODEL</code>.
        </li>
        <li>
          The answer comes back as one provider-neutral message: some text and, possibly, tool calls with their parsed
          arguments.
        </li>
        <li>
          Each tool call runs through the house store's <code>apply</code>, the same function the Objects tab calls. Its
          result goes back into the conversation as a tool message, and the next round starts.
        </li>
      </ol>
      <p>
        The turn ends when the model answers without tool calls (<code>done</code>), after 12 rounds (
        <code>max_rounds</code>), or when a request fails (<code>error</code>). The Stop button aborts the request in flight
        and keeps the edits already made.
      </p>

      <h2>The tools are the actions</h2>
      <p>
        There is no second tool layer. <code>functionTools(actions)</code> turns the domain's action registry, whose inputs are
        already JSON Schemas, into function tools; <code>npm run export-tools</code> writes them to{" "}
        <code>api/src/agent-tools.json</code>, and a test fails when that copy drifts from the registry. The API keeps its own
        copy of the wire format, so it needs none of the domain's TypeScript.
      </p>

      <h2>Refusals are part of the conversation</h2>
      <p>
        A call the domain refuses — a door wider than its wall, a material on the wrong slot, an unknown id — returns{" "}
        <code>{"{ ok: false, error: { code, message, field } }"}</code> and leaves the house untouched. That result is sent
        back to the model like any other, so it can fix its input and retry, or tell you why it cannot be done. The tab lists
        each applied edit, each refusal as <code>code message</code>, and the agent's answer.
      </p>

      <h2>Undo</h2>
      <p>
        In the app, each edit the agent applies is its own undo step, saved and drawn like an Objects-tab edit: the store
        groups every <code>apply</code> itself, and history groups do not nest. <code>runTurn</code> can make a whole turn one
        undo step when it drives a <code>History</code> directly, which is how <code>packages/agent</code>'s own tests use it.
      </p>

      <h2>What the server guards</h2>
      <ul>
        <li>Every <code>/api/*</code> route needs a valid Clerk session token; without one it answers 401.</li>
        <li>30 agent requests per account per 10 minutes; beyond that, 429 with <code>Retry-After</code>.</li>
        <li>A malformed or oversized body gets 400; a failed model request gets 502; no key configured gets 503.</li>
        <li>
          The model key is read on the server from <code>OPENAI_API_KEY_FILE</code> or <code>OPENAI_API_KEY</code>. It is
          never in the web bundle, there is no <code>VITE_*</code> variable for it, and OpenAI's error text is not logged
          because it can quote the key.
        </li>
      </ul>
    </>
  );
}
