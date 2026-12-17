import { useState } from "react";
import type { ActionError, ActionResult } from "@housecrafter/domain";
import { Icon } from "../editor/icons";

export interface Field {
  /** Input key; a dotted key (`position.x`) fills a nested object. */
  key: string;
  label: string;
  kind: "number" | "text" | "select";
  options?: { value: string; label: string }[];
  /** Shown after a number, e.g. `m` or `°`. */
  unit?: string;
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
  const start = () => Object.fromEntries(fields.map((f) => [f.key, String(initial[f.key] ?? "")]));
  const [values, setValues] = useState(start);
  const [error, setError] = useState<ActionError | null>(null);
  const changed = fields.some((f) => values[f.key] !== String(initial[f.key] ?? ""));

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
      <div className="fields">
        {fields.map((f) => (
          <label key={f.key} className={f.kind === "number" ? "field" : "field wide"}>
            <span className="field-label">{f.label}</span>
            <span className="field-box">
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
                  inputMode={f.kind === "number" ? "decimal" : undefined}
                  step="any"
                  value={values[f.key]}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                />
              )}
              {f.unit && <span className="field-unit">{f.unit}</span>}
            </span>
          </label>
        ))}
      </div>
      <div className="form-actions">
        <button
          type="button"
          className="btn"
          disabled={!changed}
          onClick={() => {
            setValues(start());
            setError(null);
          }}
        >
          Reset
        </button>
        <button type="submit" className="btn accent" disabled={!changed}>
          {submitLabel}
        </button>
      </div>
      {error && <ErrorLine error={error} />}
    </form>
  );
}

export function ErrorLine({ error }: { error: ActionError }) {
  return (
    <p className="error" role="alert">
      <Icon name="warning" size={16} />
      <span>
        {error.message} <code>{error.code}</code>
      </span>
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
