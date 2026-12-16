import { useState } from "react";
import type { ActionError, ActionResult, MaterialInfo } from "@housecrafter/domain";
import type { HouseStore } from "../house/useHouseStore";
import { categoryLabel, type MaterialCatalogue } from "../house/materials";
import { ActionForm, ErrorLine } from "./ActionForm";
import { GROUPS, createSpecs, editSpec, listObjects } from "./specs";

interface Props {
  store: HouseStore;
  catalogue: MaterialCatalogue;
  selectedId: string | null;
  onSelect(id: string | null): void;
}

/** The Objects tab: undo/reset, add forms, the object list and the selected object's editor. */
export function ObjectsPanel({ store, catalogue, selectedId, onSelect }: Props) {
  const { house } = store;
  const [adding, setAdding] = useState("");
  const [error, setError] = useState<ActionError | null>(null);
  const entries = listObjects(house);
  const specs = createSpecs(house, selectedId);
  const create = specs.find((s) => s.action === adding);
  const edit = selectedId ? editSpec(house, selectedId) : null;

  const run = (name: string, input: unknown): ActionResult => {
    const result = store.apply(name, input);
    setError(result.ok ? null : result.error);
    if (result.ok && result.select?.length) onSelect(result.select[0]!);
    return result;
  };

  return (
    <div className="objects">
      <div className="toolbar">
        <button onClick={() => { store.undo(); setError(null); }} disabled={!store.canUndo}>Undo</button>
        <button
          onClick={() => {
            if (!window.confirm("Reset to an empty house with one level? This cannot be undone.")) return;
            store.reset();
            onSelect(null);
            setError(null);
          }}
        >
          Reset
        </button>
      </div>
      {store.loadError && <ErrorLine error={store.loadError} />}

      <section>
        <h3>Add</h3>
        <select aria-label="Add object" value={adding} onChange={(e) => setAdding(e.target.value)}>
          <option value="">Choose what to add…</option>
          {specs.map((s) => (
            <option key={s.action} value={s.action}>{s.label}</option>
          ))}
        </select>
        {create && (
          <ActionForm
            key={create.action + JSON.stringify(create.initial)}
            fields={create.fields}
            initial={create.initial}
            submitLabel={`Add ${create.label.toLowerCase()}`}
            sendAll
            submit={(v) => run(create.action, v)}
          />
        )}
      </section>

      {edit && selectedId && (
        <section className="editor" aria-label="Selected object">
          <h3>{edit.title}</h3>
          <ActionForm
            key={selectedId + JSON.stringify(edit.initial)}
            fields={edit.fields}
            initial={edit.initial}
            submitLabel="Apply"
            submit={(v) => run(edit.action, edit.input(v))}
          />
          {edit.slots.map(({ slot, label, current }) => (
            <label key={slot} className="field">
              <span>{label} material</span>
              <select
                name={`material-${slot}`}
                value={current ?? ""}
                onChange={(e) => run("apply_material", { target: selectedId, slot, materialId: e.target.value || null })}
              >
                <option value="">None (plain colour)</option>
                {byCategory(catalogue.materials.filter((m) => m.allowedSlots.includes(slot))).map(([category, items]) => (
                  <optgroup key={category} label={categoryLabel(category)}>
                    {items.map((m) => (
                      <option key={m.id} value={m.id}>{m.name}</option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
          ))}
          <button
            className="danger"
            onClick={() => {
              const [name, input] = edit.remove;
              if (run(name, input).ok) onSelect(null);
            }}
          >
            Delete
          </button>
        </section>
      )}

      {error && <ErrorLine error={error} />}

      <section>
        <h3>Objects</h3>
        {GROUPS.map((group) => {
          const items = entries.filter((e) => e.group === group);
          if (items.length === 0) return null;
          return (
            <div key={group} className="object-group">
              <h4>{group}</h4>
              <ul className="object-list">
                {items.map((e) => (
                  <li key={e.id}>
                    <button className={e.id === selectedId ? "selected" : ""} data-id={e.id} onClick={() => onSelect(e.id)}>
                      {e.label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </section>
    </div>
  );
}

function byCategory(materials: readonly MaterialInfo[]): [string, MaterialInfo[]][] {
  const groups = new Map<string, MaterialInfo[]>();
  for (const m of materials) groups.set(m.category, [...(groups.get(m.category) ?? []), m]);
  return [...groups];
}
