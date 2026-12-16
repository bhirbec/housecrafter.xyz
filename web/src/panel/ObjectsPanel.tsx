import { useEffect, useRef, useState } from "react";
import { designWarnings, validateHouse, type ActionError, type ActionResult, type SurfaceSlot } from "@housecrafter/domain";
import type { Selection } from "../Viewport";
import { Icon } from "../editor/icons";
import type { HouseStore } from "../house/useHouseStore";
import type { MaterialCatalogue } from "../house/materials";
import { ActionForm, ErrorLine } from "./ActionForm";
import { GROUPS, editSpec, listObjects } from "./specs";

interface Props {
  store: HouseStore;
  catalogue: MaterialCatalogue;
  selection: Selection | null;
  onSelect(selection: Selection | null): void;
  /** Opens the material picker on one surface of the selected object. */
  onPickMaterial(slot: SurfaceSlot): void;
}

/** The Objects tab: the selected object's dimensions and surfaces, every object of the house, and what the house still lacks. */
export function ObjectsPanel({ store, catalogue, selection, onSelect, onPickMaterial }: Props) {
  const { house } = store;
  const [error, setError] = useState<ActionError | null>(null);
  const entries = listObjects(house);
  const selectedId = selection?.id ?? null;
  const edit = selectedId ? editSpec(house, selectedId) : null;
  const issues = validateHouse(house);
  const warnings = designWarnings(house);
  const top = useRef<HTMLDivElement>(null);

  // The selected object's editor is the first thing in the tab: a pick from far down the list brings it back into sight.
  useEffect(() => {
    if (selectedId) top.current?.parentElement?.scrollTo({ top: 0 });
  }, [selectedId]);

  const run = (name: string, input: unknown): ActionResult => {
    const result = store.apply(name, input);
    setError(result.ok ? null : result.error);
    if (result.ok && result.select?.length) onSelect({ id: result.select[0]! });
    return result;
  };

  return (
    <div className="objects" ref={top}>
      {store.loadError && (
        <p className="error" role="alert">
          The saved house could not be opened ({store.loadError.message}). It is kept in this browser; this is a new, empty house.
        </p>
      )}

      {edit && selectedId ? (
        <section className="editor" aria-label="Selected object">
          <h3>{edit.title}</h3>
          <ActionForm
            key={selectedId + JSON.stringify(edit.initial)}
            fields={edit.fields}
            initial={edit.initial}
            submitLabel="Apply"
            submit={(v) => run(edit.action, edit.input(v))}
          />
          {edit.slots.length > 0 && (
            <ul className="surfaces" aria-label="Surfaces and their materials">
              {edit.slots.map(({ slot, label, current, kind }) => {
                const material = catalogue.materials.find((m) => m.id === (current ?? catalogue.fallback(slot, kind)));
                return (
                  <li key={slot}>
                    <button
                      type="button"
                      className={selection?.slot === slot ? "surface picked" : "surface"}
                      data-slot={slot}
                      aria-label={`${label}: ${material?.name ?? "no material"}. Change material`}
                      onClick={() => onPickMaterial(slot)}
                    >
                      {material && <img src={material.thumb} alt="" width={36} height={36} />}
                      <span className="surface-text">
                        <span className="surface-label">{label}</span>
                        <span className="surface-material">{material?.name ?? "No material"}</span>
                      </span>
                      <span className="surface-change">Change</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <button
            className="danger"
            onClick={() => {
              const [name, input] = edit.remove;
              if (run(name, input).ok) onSelect(null);
            }}
          >
            <Icon name="trash" />
            Delete
          </button>
        </section>
      ) : (
        <p className="muted hint">Select an object in the view or in the list to edit it. Drag a selected object to move it; Add, at the top left, makes new ones.</p>
      )}

      {error && <ErrorLine error={error} />}

      <section>
        <h3>Objects</h3>
        {GROUPS.map((group) => {
          const items = entries.filter((e) => e.group === group);
          if (items.length === 0) return null;
          return (
            <details key={group} className="object-group" open={items.length <= 8 || items.some((e) => e.id === selectedId)}>
              <summary>
                {group} <span className="count">{items.length}</span>
              </summary>
              <ul className="object-list">
                {items.map((e) => (
                  <li key={e.id}>
                    <button className={e.id === selectedId ? "selected" : ""} data-id={e.id} aria-current={e.id === selectedId || undefined} onClick={() => onSelect({ id: e.id })}>
                      {e.label}
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          );
        })}
      </section>

      <section aria-label="Checks">
        <h3>Checks</h3>
        {house.rooms.length === 0 && issues.length === 0 ? (
          <p className="muted check-ok">Add a room and what the house still lacks is listed here.</p>
        ) : issues.length + warnings.length === 0 ? (
          <p className="muted check-ok">Nothing to fix: every room has a door, there is an entry and a roof.</p>
        ) : (
          <ul className="checks">
            {issues.map((i) => (
              <li key={i.message} className="check-issue">
                <button onClick={() => i.ids[0] && onSelect({ id: i.ids[0] })}>{i.message}</button>
              </li>
            ))}
            {warnings.map((w) => (
              <li key={w.message}>
                <button onClick={() => w.ids[0] && onSelect({ id: w.ids[0] })}>{w.message}</button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
