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
  /** Applies it through `apply_material` as one undo step; answers the refusal to show, or null when done. */
  onApply(materialId: string): string | null;
  onUndo(): void;
  onClose(): void;
}

const size = (m: MaterialEntry) => `${m.tileSizeMeters.u} × ${m.tileSizeMeters.v} m`;

/** The nearest tile in the next row up or down, for arrow keys over tiles that wrap and sit in sections. */
function verticalNeighbour(tiles: HTMLElement[], from: HTMLElement, down: boolean): HTMLElement | undefined {
  const r = from.getBoundingClientRect();
  const centre = r.left + r.width / 2;
  const rows = tiles.map((t) => ({ t, b: t.getBoundingClientRect() })).filter(({ b }) => (down ? b.top > r.top + 4 : b.top < r.top - 4));
  if (rows.length === 0) return undefined;
  const rowTop = down ? Math.min(...rows.map(({ b }) => b.top)) : Math.max(...rows.map(({ b }) => b.top));
  return rows.filter(({ b }) => Math.abs(b.top - rowTop) < 4).sort((a, b) => Math.abs(a.b.left + a.b.width / 2 - centre) - Math.abs(b.b.left + b.b.width / 2 - centre))[0]?.t;
}

/**
 * The materials that fit one surface of the selected object, by category. Pointing at or focusing a tile previews it
 * on the model; a click or Enter applies it at once, as one undo step, and the browser stays open on the same surface.
 */
export function MaterialPicker({ catalogue, title, surfaces, slot, onSlot, onPreview, onApply, onUndo, onClose }: Props) {
  const surface = surfaces.find((s) => s.slot === slot) ?? surfaces[0]!;
  const inUse = surface.current ?? surface.fallback;
  const [category, setCategory] = useState("all");
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [applied, setApplied] = useState<{ id: string; slot: SurfaceSlot } | null>(null);
  const [previewing, setPreviewing] = useState<string | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const preview = useRef(onPreview);
  preview.current = onPreview;

  // Another surface starts from what it wears.
  useEffect(() => {
    setCategory("all");
    setError(null);
    setPreviewing(null);
    preview.current(undefined);
  }, [slot]);
  useEffect(() => () => preview.current(undefined), []);
  // The material in use may sit below the fold of a long list: open on it, scrolling the list alone.
  useEffect(() => {
    const tile = grid.current?.querySelector<HTMLElement>(".in-use");
    const body = tile?.closest<HTMLElement>(".picker-body");
    if (!tile || !body) return;
    const top = tile.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop;
    if (top + tile.offsetHeight > body.scrollTop + body.clientHeight || top < body.scrollTop) body.scrollTop = Math.max(0, top - 8);
  }, [slot, category]);

  const fits = useMemo(() => catalogue.materials.filter((m) => m.allowedSlots.includes(surface.slot)), [catalogue, surface.slot]);
  const categories = useMemo(() => [...new Set(fits.map((m) => m.category))], [fits]);
  const words = query.trim().toLowerCase();
  const matches = (m: MaterialEntry) => !words || `${m.name} ${categoryLabel(m.category)}`.toLowerCase().includes(words);
  const shown = fits.filter((m) => (category === "all" || m.category === category) && matches(m));
  const sections = category === "all" && !words ? categories.map((c) => ({ c, items: shown.filter((m) => m.category === c) })) : [{ c: null, items: shown }];
  // A search also says why a material it finds is not offered here.
  const others = words ? catalogue.materials.filter((m) => !m.allowedSlots.includes(surface.slot) && matches(m)) : [];
  const current = catalogue.materials.find((m) => m.id === inUse);
  const pointed = catalogue.materials.find((m) => m.id === previewing);

  const show = (id: string | null) => {
    setPreviewing(id === inUse ? null : id);
    preview.current(id === null || id === inUse ? undefined : id);
  };
  const apply = (m: MaterialEntry) => {
    if (m.id === inUse) return;
    const refusal = onApply(m.id);
    setError(refusal);
    setPreviewing(null);
    if (!refusal) setApplied({ id: m.id, slot: surface.slot });
  };

  const onGridKey = (e: KeyboardEvent) => {
    const tiles = [...(grid.current?.querySelectorAll<HTMLElement>("[role=option]") ?? [])];
    const from = document.activeElement as HTMLElement;
    const at = tiles.indexOf(from);
    if (at < 0) return;
    const next =
      e.key === "ArrowRight" ? tiles[at + 1] : e.key === "ArrowLeft" ? tiles[at - 1] : e.key === "Home" ? tiles[0] : e.key === "End" ? tiles.at(-1) : e.key === "ArrowDown" || e.key === "ArrowUp" ? verticalNeighbour(tiles, from, e.key === "ArrowDown") : undefined;
    if (!next) return;
    e.preventDefault();
    next.focus();
  };

  const tile = (m: MaterialEntry, fitsHere: boolean) => (
    <button
      key={m.id}
      type="button"
      role="option"
      aria-selected={m.id === inUse}
      aria-disabled={!fitsHere || undefined}
      className={`material${m.id === inUse ? " in-use" : ""}${fitsHere ? "" : " unfit"}`}
      title={`${m.name} · ${categoryLabel(m.category)} · repeats every ${size(m)}`}
      tabIndex={m.id === inUse || (!shown.some((s) => s.id === inUse) && m === shown[0]) ? 0 : -1}
      onClick={() => apply(m)}
      onMouseEnter={() => fitsHere && show(m.id)}
      onFocus={() => fitsHere && show(m.id)}
    >
      <span className="material-swatch">
        <img src={m.thumb} alt="" width={72} height={72} loading="lazy" draggable={false} />
        {m.id === inUse && (
          <span className="material-badge" aria-hidden="true">
            <Icon name="check" size={12} />
          </span>
        )}
      </span>
      <span className="material-name">{m.name}</span>
    </button>
  );

  const appliedHere = applied && applied.slot === surface.slot && applied.id === inUse ? catalogue.materials.find((m) => m.id === applied.id) : undefined;

  return (
    <section
      className="picker"
      aria-label={`Material for ${title}, ${surface.label}`}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        if (previewing) show(null);
        else onClose();
      }}
    >
      <header className="picker-head">
        <button type="button" className="icon-button" aria-label={`Back to ${title}`} title="Back to the object" onClick={onClose}>
          <Icon name="chevron-left" />
        </button>
        <div className="picker-title">
          <h2>{surface.label}</h2>
          <p>{title}</p>
        </div>
        <button type="button" className="btn" onClick={onClose}>
          Done
        </button>
      </header>

      {surfaces.length > 1 && (
        <div className="segment picker-surfaces" role="tablist" aria-label="Surface">
          {surfaces.map((s) => {
            const worn = catalogue.materials.find((m) => m.id === (s.current ?? s.fallback));
            return (
              <button key={s.slot} type="button" role="tab" aria-selected={s.slot === surface.slot} title={`${s.label}: ${worn?.name ?? "no material"}`} onClick={() => onSlot(s.slot)}>
                {worn && <img src={worn.thumb} alt="" width={18} height={18} />}
                <span>{s.label}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="picker-current" aria-live="polite">
        {(pointed ?? current) && <img src={(pointed ?? current)!.thumb} alt="" width={34} height={34} />}
        <div>
          <span className="picker-current-label">{pointed ? "Previewing" : "In use"}</span>
          <strong>{(pointed ?? current)?.name ?? "No material"}</strong>
          <span className="picker-current-meta">{pointed ? `${categoryLabel(pointed.category)} · click to apply` : current ? `${categoryLabel(current.category)} · repeats every ${size(current)}` : ""}</span>
        </div>
      </div>

      {fits.length > 8 && (
        <label className="picker-search">
          <Icon name="search" size={16} />
          <input type="search" value={query} placeholder={`Search ${fits.length} materials`} aria-label="Search materials" onChange={(e) => setQuery(e.target.value)} />
        </label>
      )}

      {categories.length > 1 && (
        <div className="chips" role="group" aria-label="Category">
          <button type="button" aria-pressed={category === "all"} onClick={() => setCategory("all")}>
            All <span className="chip-count">{fits.length}</span>
          </button>
          {categories.map((c) => (
            <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)}>
              {categoryLabel(c)} <span className="chip-count">{fits.filter((m) => m.category === c).length}</span>
            </button>
          ))}
        </div>
      )}

      <div className="picker-body" onMouseLeave={() => show(null)}>
        <div ref={grid} role="listbox" aria-label={`Materials for ${surface.label}`} onKeyDown={onGridKey}>
          {sections.map(({ c, items }) =>
            items.length === 0 ? null : (
              <div key={c ?? "all"} role="group" aria-label={c ? categoryLabel(c) : undefined}>
                {c && <h3 className="picker-note">{categoryLabel(c)}</h3>}
                <div className="materials">{items.map((m) => tile(m, true))}</div>
              </div>
            ),
          )}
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
          <Icon name="warning" size={16} />
          <span>{error}</span>
        </p>
      )}
      {/* Always one line here, so tiles never shift under the pointer when an application is confirmed. */}
      {appliedHere && !error ? (
        <p className="picker-foot applied" role="status">
          <Icon name="check-circle" size={16} />
          <span>Applied {appliedHere.name}</span>
          <button
            type="button"
            className="text-button"
            onClick={() => {
              onUndo();
              setApplied(null);
            }}
          >
            Undo
          </button>
        </p>
      ) : (
        !error && <p className="picker-foot">Point at a material to preview it; click to apply.</p>
      )}
    </section>
  );
}
