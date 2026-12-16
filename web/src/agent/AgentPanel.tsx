import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useAuth } from "@clerk/react";
import type { AgentMessage } from "@housecrafter/agent";
import { SIGNED_OUT, STOPPED, UNREACHABLE, agentStatus, createSend, type AgentStatus } from "./api";
import { entries, runAgentTurn, shortfall, type AgentStore, type Entry } from "./turn";

interface Props {
  store: AgentStore;
  selectedId: string | null;
  onSelect(id: string | null): void;
  /** True while a turn runs, so the editor holds Undo until its one step is complete. */
  onBusy?(busy: boolean): void;
}

const EXAMPLES = [
  "Build a finished 3-bedroom house with kitchen, bathroom, doors and windows",
  "Add a door between the kitchen and the living room",
  "Put terracotta tiles on the kitchen floor",
];

const BLOCKED: Record<Exclude<AgentStatus, "ready" | "checking">, string> = {
  "signed-out": "You are signed out, so the agent cannot be asked.",
  unreachable: "The agent's server cannot be reached. Your house is safe: it is saved in this browser.",
  unconfigured: "The agent has no model key on this server.",
};

/** The Agent tab: asks `/api/agent` for edits and runs them through the store, like the Objects tab. */
export function AgentPanel({ store, selectedId, onSelect, onBusy }: Props) {
  const { getToken } = useAuth();
  const token = useRef(getToken);
  token.current = getToken;
  const [status, setStatus] = useState<AgentStatus>("checking");
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [log, setLog] = useState<Entry[]>([]);
  const [prompt, setPrompt] = useState("");
  const [running, setRunning] = useState<AbortController | null>(null);
  const [retry, setRetry] = useState<string | null>(null);
  const end = useRef<HTMLLIElement>(null);

  const check = useCallback(() => {
    setStatus("checking");
    void agentStatus(() => token.current()).then(setStatus);
  }, []);
  useEffect(check, [check]);

  // Block body: scrollIntoView can return a Promise in current browsers, and
  // React would call a returned value as the effect's cleanup.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [log, running]);
  useEffect(() => () => running?.abort(), [running]);

  async function ask(text: string) {
    if (!text || running) return;
    const controller = new AbortController();
    const before = log;
    const shown = (all: AgentMessage[]) => [...before, ...entries(all.slice(messages.length))];
    setRunning(controller);
    onBusy?.(true);
    setRetry(null);
    setPrompt("");
    setLog([...before, { kind: "user", text }]);
    const turn = await runAgentTurn({
      store,
      messages,
      prompt: text,
      selection: selectedId ? [selectedId] : undefined,
      send: createSend({ getToken: () => getToken(), signal: controller.signal }),
      onProgress: (all) => !controller.signal.aborted && setLog(shown(all)),
    });
    const notes: Entry[] = [...shortfall(turn)];
    if (turn.stop === "error") {
      const failure = turn.error ?? "The agent failed.";
      notes.push({ kind: "error", text: failure === STOPPED ? "Stopped. Edits made so far are kept; Undo removes them." : `${failure} Edits made so far are kept; Undo removes them.` });
      if (failure === SIGNED_OUT) setStatus("signed-out");
      else if (failure === UNREACHABLE) setStatus("unreachable");
      // A failed round never reached the conversation: asking again continues from the last good one.
      if (failure !== STOPPED) setRetry(text);
    } else if (turn.stop === "max_rounds") {
      notes.push({ kind: "error", text: "The agent stopped after too many steps; what it did is kept. Ask it to carry on, or Undo." });
    }
    // The prompt of a failed round is dropped so a retry does not send it twice.
    setMessages(turn.stop === "error" ? messages : turn.messages);
    setLog([...shown(turn.messages), ...notes]);
    if (turn.select?.[0]) onSelect(turn.select[0]);
    setRunning(null);
    onBusy?.(false);
  }

  const send = (e: FormEvent) => {
    e.preventDefault();
    void ask(prompt.trim());
  };
  const blocked = status !== "ready" && status !== "checking";

  return (
    <div className="agent">
      <ul className="agent-log" aria-live="polite">
        {log.length === 0 && (
          <li className="agent-empty">
            <strong>Ask for a change to the house.</strong>
            <span>The agent uses the same actions as this panel. One request is one undo step, and anything the house refuses is listed, never counted as done.</span>
            <span className="agent-examples">
              {EXAMPLES.map((x) => (
                <button key={x} type="button" disabled={blocked || !!running} onClick={() => setPrompt(x)}>
                  {x}
                </button>
              ))}
            </span>
          </li>
        )}
        {log.map((entry, i) => (
          <li key={i} className={`agent-${entry.kind}`}>
            {entry.text}
          </li>
        ))}
        {running && (
          <li className="agent-working" role="status">
            <span className="spinner" aria-hidden="true" />
            Working…
          </li>
        )}
        {retry && !running && (
          <li>
            <button type="button" className="agent-retry" onClick={() => void ask(retry)}>
              Try again
            </button>
          </li>
        )}
        <li ref={end} />
      </ul>

      {blocked && (
        <div className="agent-blocked" role="alert">
          <p>{BLOCKED[status]}</p>
          {status === "signed-out" ? <a href="/sign-in">Sign in again</a> : <button type="button" onClick={check}>Check again</button>}
        </div>
      )}

      <form className="agent-input" onSubmit={send}>
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
          placeholder={status === "checking" ? "Checking the agent…" : "Describe a change…"}
          rows={3}
          disabled={!!running || blocked}
          aria-label="Message to the agent"
        />
        <div className="agent-actions">
          {running ? (
            <button type="button" onClick={() => running.abort()}>Stop</button>
          ) : (
            <button type="submit" className="primary" disabled={!prompt.trim() || blocked}>Send</button>
          )}
          <button
            type="button"
            disabled={!!running || log.length === 0}
            onClick={() => {
              setMessages([]);
              setLog([]);
              setRetry(null);
            }}
          >
            New chat
          </button>
        </div>
      </form>
    </div>
  );
}
