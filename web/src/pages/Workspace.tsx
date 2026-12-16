import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@clerk/react";
import type { House, Point2, SurfaceSlot } from "@housecrafter/domain";
import { Viewport, type Selection, type ViewportHandle } from "../Viewport";
import { AgentPanel } from "../agent/AgentPanel";
import { AddLauncher } from "../editor/AddLauncher";
import { EditorBar } from "../editor/EditorBar";
import { MaterialPicker } from "../editor/MaterialPicker";
import { Icon } from "../editor/icons";
import { textureCatalogue } from "../house/materials";
import { fixtureIn, openingOn, planAdd, type AddContext, type AddPlan } from "../house/placement";
import { useHouseStore } from "../house/useHouseStore";
import { ObjectsPanel } from "../panel/ObjectsPanel";
import { editSpec, listObjects } from "../panel/specs";
import { PlayView } from "../walk/PlayView";
import { WALK_DISABLED_HINT, canWalk } from "../walk/session";

/** The signed-in account's editor; keyed by user so a second account starts from its own save. */
export function Workspace() {
  const { userId } = useAuth();
  if (!userId) return null;
  return <Editor key={userId} userId={userId} />;
}

interface Pick {
  entryId: string;
  type: "wall" | "room";
  prompt: string;
}

/**
 * The editor: the 3D view fills the window and everything else floats over it, so opening a panel,
 * the launcher or the material picker never resizes the canvas.
 */
export function Editor({ userId }: { userId: string }) {
  const catalogue = textureCatalogue;
  const store = useHouseStore(userId, catalogue);
  const view = useRef<ViewportHandle>(null);
  const [picked, setSelection] = useState<Selection | null>(null);
  const [tab, setTab] = useState<"objects" | "agent">("objects");
  const [playing, setPlaying] = useState(false);
  const [plan, setPlan] = useState(false);
  const [panelOpen, setPanelOpen] = useState(() => !matchMedia("(max-width: 720px)").matches);
  const [launcherOpen, setLauncherOpen] = useState(false);
  const [pick, setPick] = useState<Pick | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);
  const [materialSlot, setMaterialSlot] = useState<SurfaceSlot | null>(null);
  const [preview, setPreview] = useState<House | null>(null);
  const [busy, setBusy] = useState(false);
  const playable = canWalk(store.house);
  const selection = picked && listObjects(store.house).some((e) => e.id === picked.id) ? picked : null;
  const spec = selection ? editSpec(store.house, selection.id) : null;
  const pickerSlot = materialSlot && spec?.slots.some((s) => s.slot === materialSlot) ? materialSlot : null;

  const select = useCallback((next: Selection | null) => {
    setSelection(next);
    setPreview(null);
    // The picker follows a click on another surface and closes on anything else.
    setMaterialSlot((open) => (open && next?.slot ? next.slot : null));
  }, []);

  const context = (): AddContext => ({ house: store.house, selectedId: selection?.id ?? null, centre: view.current?.viewCentre() ?? { x: 0, z: 0 }, attempt: store.preview });

  /** Runs a launcher plan through the real action; answers the refusal text, or null when the object is in. */
  const runPlan = (plan: AddPlan, entryId: string): string | null => {
    if (plan.kind === "error") return plan.message;
    if (plan.kind === "pick") {
      setPick({ entryId, type: plan.type, prompt: plan.prompt });
      setPickError(null);
      setLauncherOpen(false);
      return null;
    }
    const result = store.apply(plan.action, plan.input);
    if (!result.ok) return result.error.message;
    const id = result.select?.[0];
    if (id) {
      select({ id });
      setTab("objects");
      // After this render, when the new object is in the scene.
      requestAnimationFrame(() => view.current?.reveal(id));
    }
    return null;
  };

  const onPicked = (id: string, point?: Point2) => {
    if (!pick) return;
    const wall = store.house.walls.find((w) => w.id === id);
    const plan: AddPlan =
      pick.type === "wall" && wall
        ? openingOn(store.house, pick.entryId as "door" | "window", wall, point)
        : fixtureIn(pick.entryId as Parameters<typeof fixtureIn>[0], id);
    const failure = runPlan(plan, pick.entryId);
    setPickError(failure);
    if (!failure) setPick(null);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (playing) return;
      const typing = (e.target as HTMLElement | null)?.closest("input, textarea, select, [contenteditable]");
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z" && !typing && !busy) {
        e.preventDefault();
        if (e.shiftKey) store.redo();
        else store.undo();
      } else if (mod && e.key.toLowerCase() === "y" && !typing && !busy) {
        e.preventDefault();
        store.redo();
      } else if (e.key === "Escape") {
        // One thing at a time, the most recent first: the pick prompt, the picker, then the selection.
        if (pick) setPick(null);
        else if (pickerSlot) setMaterialSlot(null);
        else if (!typing && !launcherOpen) select(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [store, playing, busy, pick, pickerSlot, launcherOpen, select]);

  const pickables = pick ? (pick.type === "wall" ? store.house.walls.map((w) => ({ id: w.id, label: listObjects(store.house).find((e) => e.id === w.id)!.label })) : store.house.rooms.map((r) => ({ id: r.id, label: r.name }))) : [];

  return (
    <div className={panelOpen ? "workspace" : "workspace panel-closed"}>
      {/* First in the page: one Tab from the top reaches the tool that starts everything. */}
      {!playing && (
        <AddLauncher open={launcherOpen} onOpenChange={setLauncherOpen} onAdd={(entryId) => runPlan(planAdd(entryId, context()), entryId)} />
      )}
      <div className="stage">
        <Viewport
          ref={view}
          house={preview ?? store.house}
          catalogue={catalogue}
          selection={selection}
          onSelect={select}
          plan={plan}
          plain={pickerSlot !== null}
          pick={pick ? { type: pick.type, onPick: onPicked } : null}
          onOpenMaterial={(sel) => {
            setSelection(sel);
            setMaterialSlot(sel.slot ?? null);
            setPanelOpen(true);
          }}
          tryMove={store.preview}
          commitMove={store.apply}
        />
        {playing && <PlayView house={store.house} onExit={() => setPlaying(false)} />}
      </div>

      {!playing && (
        <>
          <EditorBar
            canUndo={store.canUndo && !busy}
            canRedo={store.canRedo && !busy}
            onUndo={store.undo}
            onRedo={store.redo}
            onReset={() => {
              store.reset();
              select(null);
            }}
            plan={plan}
            onPlan={setPlan}
            playable={playable}
            playHint={playable ? "Walk through the house in first person" : WALK_DISABLED_HINT}
            onPlay={() => setPlaying(true)}
            panelOpen={panelOpen}
            onPanel={() => setPanelOpen((o) => !o)}
          />


          {pick && (
            <div className="pick-bar floating" role="group" aria-label={pick.prompt}>
              <span>{pick.prompt}: click it in the view, or choose</span>
              <select aria-label={pick.prompt} value="" onChange={(e) => e.target.value && onPicked(e.target.value)} autoFocus>
                <option value="">{pick.type === "wall" ? "a wall…" : "a room…"}</option>
                {pickables.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </select>
              <button type="button" onClick={() => setPick(null)}>Cancel</button>
              {pickError && <p className="error" role="alert">{pickError}</p>}
            </div>
          )}

          {pickerSlot && selection && spec && (
            <MaterialPicker
              catalogue={catalogue}
              title={spec.title}
              surfaces={spec.slots.map((s) => ({ slot: s.slot, label: s.label, current: s.current, fallback: catalogue.fallback(s.slot, s.kind) }))}
              slot={pickerSlot}
              onSlot={(slot) => select({ id: selection.id, slot })}
              onPreview={(materialId) => {
                const r = materialId ? store.preview("apply_material", { target: selection.id, slot: pickerSlot, materialId }) : null;
                setPreview(r?.ok ? r.state : null);
              }}
              onApply={(materialId) => {
                const r = store.apply("apply_material", { target: selection.id, slot: pickerSlot, materialId });
                setPreview(null);
                return r.ok ? null : r.error.message;
              }}
              onClose={() => {
                setPreview(null);
                setMaterialSlot(null);
              }}
            />
          )}
        </>
      )}

      {/* Floats over the canvas so opening or closing it never resizes the 3D view; read-only while playing. */}
      <aside className={pickerSlot ? "panel floating behind-picker" : "panel floating"} inert={playing} hidden={!panelOpen || playing} aria-label="Objects and agent">
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === "objects"} onClick={() => setTab("objects")}>Objects</button>
          <button role="tab" aria-selected={tab === "agent"} onClick={() => setTab("agent")}>Agent</button>
          <button className="panel-close icon-button" aria-label="Hide panel" onClick={() => setPanelOpen(false)}>
            <Icon name="close" />
          </button>
        </div>
        {/* Both stay mounted so a running agent turn and its conversation survive a tab switch. */}
        <div className="tab-body" role="tabpanel" aria-label="Objects" hidden={tab !== "objects"}>
          <ObjectsPanel
            store={store}
            catalogue={catalogue}
            selection={selection}
            onSelect={select}
            onPickMaterial={(slot) => {
              if (selection) setSelection({ id: selection.id, slot });
              setMaterialSlot(slot);
            }}
          />
        </div>
        <div className="tab-body" role="tabpanel" aria-label="Agent" hidden={tab !== "agent"}>
          <AgentPanel store={store} selectedId={selection?.id ?? null} onSelect={(id) => select(id ? { id } : null)} onBusy={setBusy} />
        </div>
      </aside>
    </div>
  );
}
