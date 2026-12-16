import { useEffect, useRef, useState, type FormEvent } from "react";
import { useAuth } from "@clerk/react";
import type { AgentMessage } from "@housecrafter/agent";
import { STOPPED, createSend } from "./api";
import { entries, runAgentTurn, type AgentStore, type Entry } from "./turn";

interface Props {
  store: AgentStore;
  selectedId: string | null;
  onSelect(id: string | null): void;
}

/** The Agent tab: asks `/api/agent` for edits and runs them through the store, like the Objects tab. */
export function AgentPanel({ store, selectedId, onSelect }: Props) {
  const { getToken } = useAuth();
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [log, setLog] = useState<Entry[]>([]);
  const [prompt, setPrompt] = useState("");
  const [running, setRunning] = useState<AbortController | null>(null);
  const end = useRef<HTMLLIElement>(null);

  // Block body: scrollIntoView can return a Promise in current browsers, and
  // React would call a returned value as the effect's cleanup.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [log]);
  useEffect(() => () => running?.abort(), [running]);

  async function send(e: FormEvent) {
    e.preventDefault();
    const text = prompt.trim();
    if (!text || running) return;
    const controller = new AbortController();
    const before = log;
    const shown = (all: AgentMessage[]) => [...before, ...entries(all.slice(messages.length))];
    setRunning(controller);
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
    setMessages(turn.messages);
    const notes: Entry[] =
      turn.stop === "error"
        ? [{ kind: "error", text: turn.error ?? "The agent failed." }]
        : turn.stop === "max_rounds"
          ? [{ kind: "error", text: "The agent stopped after too many steps." }]
          : [];
    setLog([...shown(turn.messages), ...notes]);
    if (turn.select?.[0]) onSelect(turn.select[0]);
    setRunning(null);
  }

  return (
    <div className="agent">
      <ul className="agent-log" aria-live="polite">
        {log.length === 0 && (
          <li className="agent-hint">Ask for an edit, e.g. “add a 4 x 3 m room with a door on the south wall”. Each edit can be undone.</li>
        )}
        {log.map((entry, i) => (
          <li key={i} className={`agent-${entry.kind}`}>
            {entry.text === STOPPED ? "Stopped. Edits made so far are kept; Undo removes them." : entry.text}
          </li>
        ))}
        {running && <li className="agent-working">Working…</li>}
        <li ref={end} />
      </ul>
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
          placeholder="Describe a change…"
          rows={3}
          disabled={!!running}
          aria-label="Message to the agent"
        />
        <div className="agent-actions">
          {running ? (
            <button type="button" onClick={() => running.abort()}>Stop</button>
          ) : (
            <button type="submit" className="primary" disabled={!prompt.trim()}>Send</button>
          )}
          <button
            type="button"
            disabled={!!running || messages.length === 0}
            onClick={() => {
              setMessages([]);
              setLog([]);
            }}
          >
            New chat
          </button>
        </div>
      </form>
    </div>
  );
}
