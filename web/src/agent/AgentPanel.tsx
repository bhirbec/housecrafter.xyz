import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { useAuth } from "@clerk/react";
import type { AgentMessage } from "@housecrafter/agent";
import { Icon } from "../editor/icons";
import { SIGNED_OUT, STOPPED, UNREACHABLE, agentStatus, createSend, type AgentStatus } from "./api";
import { entries, groupLog, runAgentTurn, shortfall, type AgentStore, type Entry } from "./turn";

interface Props {
  store: AgentStore;
  selectedId: string | null;
  /** The selected object's name, shown as what the agent is told is selected. */
  selectedLabel?: string | null;
  onSelect(id: string | null): void;
  /** True while a turn runs, so the editor holds Undo until its one step is complete. */
  onBusy?(busy: boolean): void;
  /** Whether the tab is on screen: a check that failed is made again when it is shown. */
  shown?: boolean;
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

/** How many of a running turn's latest edits stay in sight while the rest fold into the count. */
const TAIL = 4;

/** The Agent tab: asks `/api/agent` for edits and runs them through the store, like the Objects tab. */
export function AgentPanel({ store, selectedId, selectedLabel, onSelect, onBusy, shown = true }: Props) {
  const { getToken } = useAuth();
  const token = useRef(getToken);
  token.current = getToken;
  const [status, setStatus] = useState<AgentStatus>("checking");
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [log, setLog] = useState<Entry[]>([]);
  const [prompt, setPrompt] = useState("");
  const [running, setRunning] = useState<AbortController | null>(null);
  const [retry, setRetry] = useState<string | null>(null);
  const [opened, setOpened] = useState<Set<number>>(() => new Set());
  const [seconds, setSeconds] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  const check = useCallback(() => {
    setStatus("checking");
    void agentStatus(() => token.current()).then(setStatus);
  }, []);
  useEffect(check, [check]);
  const blocked = status !== "ready" && status !== "checking";
  // On showing the tab only, so a check that failed is not repeated in a loop.
  useEffect(() => {
    if (shown && blocked) check();
  }, [shown]);

  // The log is read to its end as it grows; scrolling it by hand never moves the panel or the page.
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [log, running, retry]);
  useEffect(() => () => running?.abort(), [running]);
  useEffect(() => {
    if (!running) return;
    setSeconds(0);
    const started = Date.now();
    const timer = window.setInterval(() => setSeconds(Math.round((Date.now() - started) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [running]);

  // The box is as tall as its text, from two lines up to its CSS maximum, past which it scrolls.
  useLayoutEffect(() => {
    const box = input.current;
    if (!box || !shown) return;
    box.style.height = "0";
    box.style.height = `${box.scrollHeight}px`;
  }, [prompt, shown]);

  async function ask(text: string) {
    if (!text || running) return;
    const controller = new AbortController();
    const before = log;
    const shownLog = (all: AgentMessage[]) => [...before, ...entries(all.slice(messages.length))];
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
      onProgress: (all) => !controller.signal.aborted && setLog(shownLog(all)),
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
    setLog([...shownLog(turn.messages), ...notes]);
    if (turn.select?.[0]) onSelect(turn.select[0]);
    setRunning(null);
    onBusy?.(false);
  }

  const send = (e: FormEvent) => {
    e.preventDefault();
    void ask(prompt.trim());
  };
  const items = groupLog(log);
  const lastActivity = items.reduce((at, item, i) => (item.kind === "activity" ? i : at), -1);
  const known = new Set(Object.values(store.house).flatMap((list) => (Array.isArray(list) ? list.map((o: { id?: string }) => o.id) : [])));

  const activity = (list: Entry[], index: number) => {
    const edits = list.filter((e) => e.kind === "action").length;
    const refused = list.filter((e) => e.kind === "refused").length;
    const live = running !== null && index === lastActivity;
    const open = opened.has(index);
    const visible = open ? list : live ? list.slice(-TAIL) : [];
    return (
      <li key={index} className={live ? "activity live" : "activity"}>
        <button
          type="button"
          className="activity-head"
          aria-expanded={open}
          onClick={() => setOpened((all) => new Set(all.has(index) ? [...all].filter((i) => i !== index) : [...all, index]))}
        >
          <Icon name="tool" size={16} />
          <span>
            {edits} {edits === 1 ? "edit" : "edits"}
            {refused > 0 && <span className="activity-refused"> · {refused} refused</span>}
          </span>
          <Icon name={open ? "chevron-down" : "chevron-right"} size={16} />
        </button>
        {visible.length > 0 && (
          <ul className="activity-list">
            {!open && list.length > visible.length && <li className="act act-more">… {list.length - visible.length} earlier</li>}
            {visible.map((e, i) => {
              const target = e.kind === "action" ? e.ids?.find((id) => known.has(id)) : undefined;
              return (
                <li key={i} className={`act act-${e.kind}`}>
                  <Icon name={e.kind === "action" ? "check" : e.kind === "refused" ? "close" : "info"} size={14} />
                  {target ? (
                    <button type="button" title="Select it in the view" onClick={() => onSelect(target)}>
                      {e.text}
                    </button>
                  ) : (
                    <span>{e.text}</span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </li>
    );
  };

  return (
    <div className="agent">
      <div className="agent-head">
        <p>Builds and changes the house from a description. One request is one undo step.</p>
        <button
          type="button"
          className="btn small"
          disabled={!!running || log.length === 0}
          onClick={() => {
            setMessages([]);
            setLog([]);
            setRetry(null);
            setOpened(new Set());
          }}
        >
          New chat
        </button>
      </div>

      <div className="agent-scroll" ref={scroller}>
        {log.length === 0 ? (
          <div className="agent-empty">
            <strong>What should the agent build?</strong>
            <span>It uses the same actions as the Objects tab, so anything it does can be inspected and undone. Edits the house refuses are listed, never counted as done.</span>
            <span className="agent-examples">
              {EXAMPLES.map((x) => (
                <button
                  key={x}
                  type="button"
                  disabled={blocked || !!running}
                  onClick={() => {
                    setPrompt(x);
                    input.current?.focus();
                  }}
                >
                  {x}
                </button>
              ))}
            </span>
          </div>
        ) : (
          <ul className="agent-log" aria-live="polite">
            {items.map((item, i) =>
              item.kind === "activity" ? (
                activity(item.entries, i)
              ) : (
                <li key={i} className={`agent-${item.kind}`}>
                  {(item.kind === "error" || item.kind === "undone" || item.kind === "notice") && <Icon name={item.kind === "notice" ? "info" : "warning"} size={16} />}
                  <span>{item.text}</span>
                </li>
              ),
            )}
            {running && (
              <li className="agent-working" role="status">
                <span className="spinner" aria-hidden="true" />
                Working… {seconds > 0 && <span className="muted">{seconds} s</span>}
              </li>
            )}
            {retry && !running && (
              <li>
                <button type="button" className="btn" onClick={() => void ask(retry)}>
                  Try again
                </button>
              </li>
            )}
          </ul>
        )}
      </div>

      {blocked ? (
        <div className="agent-blocked" role="alert">
          <Icon name="warning" size={18} />
          <p>{BLOCKED[status]}</p>
          {status === "signed-out" ? (
            <a className="btn" href="/sign-in">
              Sign in again
            </a>
          ) : (
            <button type="button" className="btn" onClick={check}>
              Check again
            </button>
          )}
        </div>
      ) : (
        <form className="composer" onSubmit={send}>
          <textarea
            ref={input}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              // Enter sends; with Shift, or while an IME composes a character, it writes.
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229) return;
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }}
            placeholder={status === "checking" ? "Checking the agent…" : "Describe a change to the house…"}
            rows={2}
            enterKeyHint="send"
            aria-label="Message to the agent"
          />
          <div className="composer-row">
            {selectedId && selectedLabel ? (
              <span className="context-chip" title="The agent is told what is selected, so “this” and “it” mean it">
                <Icon name="focus" size={14} />
                <span>{selectedLabel}</span>
                <button type="button" aria-label="Clear the selection" onClick={() => onSelect(null)}>
                  <Icon name="close" size={12} />
                </button>
              </span>
            ) : (
              <span className="composer-hint">Enter to send · Shift+Enter for a new line</span>
            )}
            {running ? (
              <button type="button" className="icon-button tone-danger" aria-label="Stop" title="Stop the agent and keep what it has done" onClick={() => running.abort()}>
                <Icon name="stop" />
              </button>
            ) : (
              <button type="submit" className="icon-button tone-accent" aria-label="Send" title="Send (Enter; Shift+Enter for a new line)" disabled={!prompt.trim()}>
                <Icon name="send" />
              </button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
