import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { SurfaceSlot } from "@housecrafter/domain";
import { categoryLabel, type MaterialCatalogue, type MaterialEntry } from "../house/materials";
import { Icon } from "./icons";

export interface Surface {
  slot: SurfaceSlot;
  label: string;
  /** The material on it, when one was set. */
  current: string | undefined;
  /** What it is drawn with while none is set. */
  fallback: string;
}

interface Props {
  catalogue: MaterialCatalogue;
  /** The object being dressed, e.g. "Wall wall_3". */
  title: string;
  surfaces: Surface[];
  slot: SurfaceSlot;
  onSlot(slot: SurfaceSlot): void;
  /** Shows a material on the model without applying it; `undefined` puts the saved one back. */
  onPreview(materialId: string | undefined): void;
  /** Applies it through `apply_material`; answers the refusal to show, or null when done. */
  onApply(materialId: string): string | null;
  onClose(): void;
}

const size = (m: MaterialEntry) => `${m.tileSizeMeters.u} × ${m.tileSizeMeters.v} m`;

/**
 * Thumbnails of the materials that fit one surface. Pointing at or focusing one previews it on the
 * model, clicking chooses it, Apply commits it as one undo step; Cancel or Esc puts the model back.
 */
export function MaterialPicker({ catalogue, title, surfaces, slot, onSlot, onPreview, onApply, onClose }: Props) {
  const surface = surfaces.find((s) => s.slot === slot) ?? surfaces[0]!;
  const inUse = surface.current ?? surface.fallback;
  const [chosen, setChosen] = useState(inUse);
  const [category, setCategory] = useState("all");
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const preview = useRef(onPreview);
  preview.current = onPreview;

  // A new surface starts from what it wears.
  useEffect(() => {
    setChosen(inUse);
    setCategory("all");
    setError(null);
    preview.current(undefined);
  }, [slot, inUse]);
  useEffect(() => () => preview.current(undefined), []);
  // The material in use may sit below the fold of a long list: open on it.
  useEffect(() => {
    grid.current?.querySelector(".in-use")?.scrollIntoView({ block: "nearest" });
  }, [slot, category]);

  const fits = useMemo(() => catalogue.materials.filter((m) => m.allowedSlots.includes(surface.slot)), [catalogue, surface.slot]);
  const categories = useMemo(() => [...new Set(fits.map((m) => m.category))], [fits]);
  const words = query.trim().toLowerCase();
  const matches = (m: MaterialEntry) => !words || `${m.name} ${categoryLabel(m.category)}`.toLowerCase().includes(words);
  const shown = fits.filter((m) => (category === "all" || m.category === category) && matches(m));
  // A search also says why a material it finds is not offered here.
  const others = words ? catalogue.materials.filter((m) => !m.allowedSlots.includes(surface.slot) && matches(m)) : [];
  const picked = catalogue.materials.find((m) => m.id === chosen);

  const show = (id: string) => preview.current(id === inUse ? undefined : id);
  const choose = (m: MaterialEntry) => {
    setChosen(m.id);
    setError(null);
    show(m.id);
  };
  const apply = (id: string) => {
    const refusal = onApply(id);
    setError(refusal);
    if (!refusal) onClose();
  };

  const onGridKey = (e: KeyboardEvent) => {
    const tiles = [...(grid.current?.querySelectorAll<HTMLElement>("[role=option]") ?? [])];
    const at = tiles.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    const columns = tiles.filter((t) => t.offsetTop === tiles[0]!.offsetTop).length || 1;
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }[e.key];
    const next = e.key === "Home" ? 0 : e.key === "End" ? tiles.length - 1 : step === undefined ? -1 : at + step;
    if (next < 0 || next >= tiles.length) return;
    e.preventDefault();
    tiles[next]!.focus();
  };

  const tile = (m: MaterialEntry, fitsHere: boolean) => (
    <button
      key={m.id}
      type="button"
      role="option"
      aria-selected={chosen === m.id}
      aria-disabled={!fitsHere || undefined}
      className={`material${m.id === inUse ? " in-use" : ""}${fitsHere ? "" : " unfit"}`}
      title={`${m.name} · ${categoryLabel(m.category)} · repeats every ${size(m)}`}
      tabIndex={chosen === m.id || (!shown.some((s) => s.id === chosen) && m === shown[0]) ? 0 : -1}
      onClick={() => (fitsHere ? choose(m) : apply(m.id))}
      onMouseEnter={() => fitsHere && show(m.id)}
      onFocus={() => fitsHere && show(m.id)}
    >
      <img src={m.thumb} alt="" width={72} height={72} loading="lazy" draggable={false} />
      <span className="material-name">{m.name}</span>
      {m.id === inUse && (
        <span className="material-badge">
          <Icon name="check" />
          In use
        </span>
      )}
    </button>
  );

  return (
    <section
      className="picker floating"
      role="dialog"
      aria-label={`Material for ${title}, ${surface.label}`}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        onClose();
      }}
    >
      <header className="picker-head">
        <div>
          <h2>Material</h2>
          <p>
            {title} · {surface.label}
          </p>
        </div>
        <button type="button" className="icon-button" aria-label="Cancel and close the material picker" onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>

      {surfaces.length > 1 && (
        <div className="segment picker-surfaces" role="tablist" aria-label="Surface">
          {surfaces.map((s) => (
            <button key={s.slot} type="button" role="tab" aria-selected={s.slot === surface.slot} onClick={() => onSlot(s.slot)}>
              {s.label}
            </button>
          ))}
        </div>
      )}

      {fits.length > 8 && (
        <label className="picker-search">
          <Icon name="search" />
          <input type="search" value={query} placeholder="Search materials" aria-label="Search materials" onChange={(e) => setQuery(e.target.value)} />
        </label>
      )}

      {categories.length > 1 && (
        <div className="chips" role="group" aria-label="Category">
          <button type="button" aria-pressed={category === "all"} onClick={() => setCategory("all")}>
            All {fits.length}
          </button>
          {categories.map((c) => (
            <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)}>
              {categoryLabel(c)}
            </button>
          ))}
        </div>
      )}

      <div className="picker-body" onMouseLeave={() => show(chosen)}>
        <div ref={grid} className="materials" role="listbox" aria-label={`Materials for ${surface.label}`} onKeyDown={onGridKey}>
          {shown.map((m) => tile(m, true))}
        </div>
        {shown.length === 0 && <p className="muted">No material for this surface matches “{query}”.</p>}
        {others.length > 0 && (
          <>
            <h3 className="picker-note">Not for {surface.label.toLowerCase()}</h3>
            <div className="materials" role="listbox" aria-label="Materials that do not fit this surface">
              {others.map((m) => tile(m, false))}
            </div>
          </>
        )}
      </div>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <footer className="picker-foot">
        <p className="picker-chosen" aria-live="polite">
          {picked ? `${picked.name} · repeats every ${size(picked)}` : ""}
        </p>
        <button type="button" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="primary" disabled={chosen === inUse} onClick={() => apply(chosen)}>
          Apply
        </button>
      </footer>
    </section>
  );
}
