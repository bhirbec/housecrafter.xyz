import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { designWarnings, validateHouse, type ActionError, type ActionResult, type SurfaceSlot } from "@housecrafter/domain";
import type { Selection } from "../Viewport";
import { Icon } from "../editor/icons";
import type { HouseStore } from "../house/useHouseStore";
import type { MaterialCatalogue } from "../house/materials";
import { ActionForm, ErrorLine } from "./ActionForm";
import { GROUPS, editSpec, listObjects, type ObjectEntry } from "./specs";

interface Props {
  store: HouseStore;
  catalogue: MaterialCatalogue;
  selection: Selection | null;
  /** `from` says whether the pick came from the list, which then brings the object into sight. */
  onSelect(selection: Selection | null, from?: "list"): void;
  /** Opens the material browser on one surface of the selected object. */
  onPickMaterial(slot: SurfaceSlot): void;
  /** Frames object `id` in the view. */
  onFrame(id: string): void;
}

/** A group with more objects than this starts folded, until something in it is selected. */
const FOLD_OVER = 8;

/**
 * The Objects tab: the selected object's surfaces and dimensions on top, every object of the house under it, and
 * what the house still lacks. A pick in the view selects and scrolls to its row; a row selects in the view.
 */
export function ObjectsPanel({ store, catalogue, selection, onSelect, onPickMaterial, onFrame }: Props) {
  const { house } = store;
  const [error, setError] = useState<ActionError | null>(null);
  const [filter, setFilter] = useState("");
  const [folded, setFolded] = useState<Set<string>>(() => new Set());
  const [unfolded, setUnfolded] = useState<Set<string>>(() => new Set());
  const list = useRef<HTMLDivElement>(null);
  const all = listObjects(house);
  const selectedId = selection?.id ?? null;
  const entry = all.find((e) => e.id === selectedId);
  const edit = selectedId ? editSpec(house, selectedId) : null;
  const issues = validateHouse(house);
  const warnings = designWarnings(house);
  const words = filter.trim().toLowerCase();
  const shown = words ? all.filter((e) => `${e.name} ${e.meta} ${e.id}`.toLowerCase().includes(words)) : all;

  const isOpen = (group: string, items: ObjectEntry[]) =>
    !!words || items.some((e) => e.id === selectedId) || (items.length > FOLD_OVER ? unfolded.has(group) : !folded.has(group));
  const toggle = (group: string, open: boolean, items: ObjectEntry[]) => {
    const flip = (set: Set<string>, on: boolean) => new Set(on ? [...set, group] : [...set].filter((g) => g !== group));
    if (items.length > FOLD_OVER) setUnfolded((s) => flip(s, !open));
    else setFolded((s) => flip(s, open));
  };

  // A pick in the view brings its row into sight inside the list, without scrolling anything around the panel.
  useEffect(() => {
    const box = list.current;
    const row = selectedId ? box?.querySelector<HTMLElement>(`[data-id="${CSS.escape(selectedId)}"]`) : null;
    if (!box || !row) return;
    const top = row.offsetTop;
    if (top < box.scrollTop + 28) box.scrollTop = Math.max(0, top - 36);
    else if (top + row.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = top + row.offsetHeight - box.clientHeight + 8;
  }, [selectedId]);
  useEffect(() => setError(null), [selectedId]);

  const run = (name: string, input: unknown): ActionResult => {
    const result = store.apply(name, input);
    setError(result.ok ? null : result.error);
    if (result.ok && result.select?.length) onSelect({ id: result.select[0]! });
    return result;
  };

  // Up and down walk the rows that are showing, selecting as they go, as a list in a desktop app does.
  const onListKey = (e: KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const rows = [...(list.current?.querySelectorAll<HTMLButtonElement>("button.row") ?? [])];
    const at = rows.indexOf(document.activeElement as HTMLButtonElement);
    const next = rows[at < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)))];
    if (!next) return;
    e.preventDefault();
    next.focus();
    onSelect({ id: next.dataset.id! }, "list");
  };

  return (
    <div className="objects">
      {store.loadError && (
        <p className="error" role="alert">
          <Icon name="warning" size={16} />
          <span>The saved house could not be opened ({store.loadError.message}). It is kept in this browser; this is a new, empty house.</span>
        </p>
      )}

      {edit && selectedId ? (
        <section className="inspector" aria-label="Selected object">
          <header className="inspector-head">
            <span className="inspector-icon" aria-hidden="true">
              <Icon name={entry?.icon ?? "objects"} />
            </span>
            <div className="inspector-title">
              <h2>{edit.title}</h2>
              {entry && <p>{entry.meta}</p>}
            </div>
            <button type="button" className="icon-button" aria-label="Frame it in the view" title="Frame it in the view (F)" onClick={() => onFrame(selectedId)}>
              <Icon name="focus" />
            </button>
            <button
              type="button"
              className="icon-button tone-danger-ghost"
              aria-label="Delete it"
              title="Delete (Delete key; Undo brings it back)"
              onClick={() => {
                const [name, input] = edit.remove;
                if (run(name, input).ok) onSelect(null);
              }}
            >
              <Icon name="trash" />
            </button>
            <button type="button" className="icon-button" aria-label="Deselect" title="Deselect (Esc)" onClick={() => onSelect(null)}>
              <Icon name="close" />
            </button>
          </header>

          {edit.slots.length > 0 && (
            <div className="inspector-section">
              <h3>Materials</h3>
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
                        {material ? <img src={material.thumb} alt="" width={36} height={36} /> : <span className="surface-blank" />}
                        <span className="surface-text">
                          <span className="surface-label">{label}</span>
                          <span className="surface-material">{material?.name ?? "No material"}</span>
                        </span>
                        <Icon name="chevron-right" size={16} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <div className="inspector-section">
            <h3>Properties</h3>
            <ActionForm key={selectedId + JSON.stringify(edit.initial)} fields={edit.fields} initial={edit.initial} submitLabel="Apply" submit={(v) => run(edit.action, edit.input(v))} />
          </div>
          {error && <ErrorLine error={error} />}
        </section>
      ) : (
        <p className="hint">
          Click an object in the view or in the list to edit it, and drag it to move it. Two fingers orbit, a pinch zooms; <kbd>?</kbd> lists every gesture and key.
        </p>
      )}

      <section className="outline" aria-label="Objects">
        <div className="outline-head">
          <h3>
            Objects <span className="count">{all.length}</span>
          </h3>
          {all.length > FOLD_OVER && (
            <label className="filter">
              <Icon name="search" size={14} />
              <input type="search" value={filter} placeholder="Filter" aria-label="Filter objects" onChange={(e) => setFilter(e.target.value)} />
            </label>
          )}
        </div>
        <div className="outline-list" ref={list} onKeyDown={onListKey}>
          {GROUPS.map((group) => {
            const items = shown.filter((e) => e.group === group);
            if (items.length === 0) return null;
            const open = isOpen(group, items);
            return (
              <div key={group} className="object-group">
                <button type="button" className="group-head" aria-expanded={open} onClick={() => toggle(group, open, items)}>
                  <Icon name={open ? "chevron-down" : "chevron-right"} size={14} />
                  <span>{group}</span>
                  <span className="count">{items.length}</span>
                </button>
                {open &&
                  items.map((e) => (
                    <button
                      key={e.id}
                      type="button"
                      className={e.id === selectedId ? "row selected" : "row"}
                      data-id={e.id}
                      aria-current={e.id === selectedId || undefined}
                      onClick={() => onSelect({ id: e.id }, "list")}
                      onDoubleClick={() => onFrame(e.id)}
                    >
                      <Icon name={e.icon} size={16} />
                      <span className="row-name">{e.name}</span>
                      <span className="row-meta">{e.meta}</span>
                    </button>
                  ))}
              </div>
            );
          })}
          {shown.length === 0 && <p className="muted">Nothing matches “{filter}”.</p>}

          <div className="checks-block" aria-label="Checks" role="group">
            <h3>
              Checks{" "}
              {issues.length + warnings.length > 0 && (
                <span className={issues.length ? "count count-bad" : "count count-warn"}>{issues.length + warnings.length}</span>
              )}
            </h3>
            {house.rooms.length === 0 && issues.length === 0 ? (
              <p className="muted check-ok">Add a room and what the house still lacks is listed here.</p>
            ) : issues.length + warnings.length === 0 ? (
              <p className="muted check-ok">
                <Icon name="check-circle" size={16} /> Nothing to fix: every room has a door, there is an entry and a roof.
              </p>
            ) : (
              <ul className="checks">
                {issues.map((i) => (
                  <li key={i.message} className="check-issue">
                    <button type="button" onClick={() => i.ids[0] && onSelect({ id: i.ids[0] }, "list")}>
                      <Icon name="x-circle" size={16} />
                      <span>{i.message}</span>
                    </button>
                  </li>
                ))}
                {warnings.map((w) => (
                  <li key={w.message} className="check-warning">
                    <button type="button" onClick={() => w.ids[0] && onSelect({ id: w.ids[0] }, "list")}>
                      <Icon name="warning" size={16} />
                      <span>{w.message}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
