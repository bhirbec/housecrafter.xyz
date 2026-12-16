import { useState } from "react";
import type { ActionError, ActionResult } from "@housecrafter/domain";

export interface Field {
  /** Input key; a dotted key (`position.x`) fills a nested object. */
  key: string;
  label: string;
  kind: "number" | "text" | "select";
  options?: { value: string; label: string }[];
}

interface Props {
  fields: Field[];
  initial: Record<string, unknown>;
  submitLabel: string;
  /** Builds the action input from the fields that changed (or all of them when `sendAll`). */
  submit(values: Record<string, unknown>): ActionResult;
  sendAll?: boolean;
  onDone?(result: ActionResult): void;
}

/** A form whose submit is one domain action; a refusal is shown inline and the house is untouched. */
export function ActionForm({ fields, initial, submitLabel, submit, sendAll, onDone }: Props) {
  const [values, setValues] = useState(() => Object.fromEntries(fields.map((f) => [f.key, String(initial[f.key] ?? "")])));
  const [error, setError] = useState<ActionError | null>(null);

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const out: Record<string, unknown> = {};
    for (const f of fields) {
      const raw = values[f.key] ?? "";
      if (!sendAll && raw === String(initial[f.key] ?? "")) continue;
      if (raw === "" && f.kind !== "text") continue;
      setPath(out, f.key, f.kind === "number" ? Number(raw) : raw);
    }
    const result = submit(out);
    setError(result.ok ? null : result.error);
    onDone?.(result);
  };

  return (
    <form className="action-form" onSubmit={onSubmit}>
      {fields.map((f) => (
        <label key={f.key} className="field">
          <span>{f.label}</span>
          {f.kind === "select" ? (
            <select name={f.key} value={values[f.key]} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}>
              {f.options!.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          ) : (
            <input
              name={f.key}
              type={f.kind === "number" ? "number" : "text"}
              step="any"
              value={values[f.key]}
              onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
            />
          )}
        </label>
      ))}
      <button type="submit">{submitLabel}</button>
      {error && <ErrorLine error={error} />}
    </form>
  );
}

export function ErrorLine({ error }: { error: ActionError }) {
  return (
    <p className="error" role="alert">
      <code>{error.code}</code> {error.message}
    </p>
  );
}

function setPath(obj: Record<string, unknown>, path: string, value: unknown) {
  const [head, ...rest] = path.split(".");
  if (rest.length === 0) {
    obj[head!] = value;
    return;
  }
  const child = (obj[head!] ??= {}) as Record<string, unknown>;
  setPath(child, rest.join("."), value);
}
