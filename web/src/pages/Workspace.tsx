import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useAuth } from "@clerk/react";
import type { House, Point2, SurfaceSlot } from "@housecrafter/domain";
import { Viewport, type Insets, type Selection, type ViewportHandle } from "../Viewport";
import { AgentPanel } from "../agent/AgentPanel";
import { AddLauncher } from "../editor/AddLauncher";
import { EditorBar } from "../editor/EditorBar";
import { HelpOverlay } from "../editor/HelpOverlay";
import { MaterialPicker } from "../editor/MaterialPicker";
import { Icon } from "../editor/icons";
import { textureCatalogue } from "../house/materials";
import { fixtureIn, openingOn, planAdd, type AddContext, type AddPlan } from "../house/placement";
import { useHouseStore } from "../house/useHouseStore";
import { ObjectsPanel } from "../panel/ObjectsPanel";
import { editSpec, listObjects } from "../panel/specs";
import { defaultDevice, readNavigation, saveNavigation, type Device, type Navigation } from "../scene/navigation";
import { useTheme } from "../theme";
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

type Tab = "objects" | "agent";
const TABS: Tab[] = ["objects", "agent"];
const NARROW = "(max-width: 720px)";

/**
 * The editor: the 3D view fills the window and everything else floats over it, so opening a panel, the launcher or
 * the material browser never resizes the canvas.
 */
export function Editor({ userId }: { userId: string }) {
  const catalogue = textureCatalogue;
  const store = useHouseStore(userId, catalogue);
  const view = useRef<ViewportHandle>(null);
  const theme = useTheme();
  const [picked, setSelection] = useState<Selection | null>(null);
  const [tab, setTab] = useState<Tab>("objects");
  const [playing, setPlaying] = useState(false);
  const [plan, setPlan] = useState(false);
  const [panelOpen, setPanelOpen] = useState(() => !matchMedia(NARROW).matches);
  const [launcherOpen, setLauncherOpen] = useState(false);
  const [pick, setPick] = useState<Pick | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);
  const [materialSlot, setMaterialSlot] = useState<SurfaceSlot | null>(null);
  const [preview, setPreview] = useState<House | null>(null);
  const [busy, setBusy] = useState(false);
  const [help, setHelp] = useState(false);
  /** A refusal of an edit made from a key or the selection bar, where no form is open to show it. */
  const [notice, setNotice] = useState<string | null>(null);
  const [navigation, setNavigationState] = useState<Navigation>(readNavigation);
  const [device, setDevice] = useState<Device>(() => defaultDevice(navigator.platform || navigator.userAgent));
  const panel = useRef<HTMLElement>(null);
  const [insets, setInsets] = useState<Insets>({ right: 0, bottom: 0 });
  const playable = canWalk(store.house);
  const objects = listObjects(store.house);
  const selection = picked && objects.some((e) => e.id === picked.id) ? picked : null;
  const entry = selection ? objects.find((e) => e.id === selection.id) : undefined;
  const spec = selection ? editSpec(store.house, selection.id) : null;
  const pickerSlot = materialSlot && spec?.slots.some((s) => s.slot === materialSlot) ? materialSlot : null;

  const select = useCallback((next: Selection | null) => {
    setSelection(next);
    setPreview(null);
    // The browser follows a click on another surface and closes on anything else.
    setMaterialSlot((open) => (open && next?.slot ? next.slot : null));
  }, []);
  /** A pick from a list or the agent's log: selected, then brought into sight once it is drawn. */
  const selectAndReveal = (next: Selection | null) => {
    select(next);
    if (next) requestAnimationFrame(() => view.current?.reveal(next.id));
  };
  const openMaterials = (sel: Selection) => {
    setSelection(sel);
    setMaterialSlot(sel.slot ?? null);
    setTab("objects");
    setPanelOpen(true);
  };
  const remove = () => {
    if (!spec || busy) return;
    const [name, input] = spec.remove;
    const result = store.apply(name, input);
    if (result.ok) select(null);
    setNotice(result.ok ? null : `Not deleted: ${result.error.message}`);
  };
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const chooseNavigation = (next: Navigation) => {
    setNavigationState(next);
    saveNavigation(next);
  };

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
      selectAndReveal({ id });
      setTab("objects");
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

  // What the panel covers, so the view frames the house in the rest: its width on the right, or a phone's sheet.
  useLayoutEffect(() => {
    const el = panel.current;
    const measure = () => {
      let next = { right: 0, bottom: 0 };
      if (el && panelOpen && !playing) {
        const r = el.getBoundingClientRect();
        next = r.top > window.innerHeight * 0.3 ? { right: 0, bottom: Math.round(window.innerHeight - r.top) } : { right: Math.round(window.innerWidth - r.left), bottom: 0 };
      }
      setInsets((now) => (now.right === next.right && now.bottom === next.bottom ? now : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (el) observer.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [panelOpen, playing]);

  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e: KeyboardEvent) => {
    if (playing) return;
    const typing = (e.target as HTMLElement | null)?.closest("input, textarea, select, [contenteditable]");
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();
    if (mod && key === "z" && !typing && !busy) {
      e.preventDefault();
      if (e.shiftKey) store.redo();
      else store.undo();
    } else if (mod && key === "y" && !typing && !busy) {
      e.preventDefault();
      store.redo();
    } else if (e.key === "Escape") {
      // One thing at a time, the most recent first: the pick prompt, the material browser, then the selection.
      if (pick) setPick(null);
      else if (pickerSlot) setMaterialSlot(null);
      else if (!typing && !launcherOpen) select(null);
    } else if (typing || mod || e.altKey || help || launcherOpen) {
      return;
    } else if (e.key === "?" || (e.key === "/" && e.shiftKey)) {
      e.preventDefault();
      setHelp(true);
    } else if ((e.key === "Delete" || e.key === "Backspace") && selection && !pickerSlot) {
      e.preventDefault();
      remove();
    } else if (key === "f") {
      view.current?.frame(selection?.id ?? null);
    } else if (e.key === "Home") {
      view.current?.view(plan ? "top" : "iso");
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const onTabKey = (e: ReactKeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = TABS[(TABS.indexOf(tab) + step + TABS.length) % TABS.length]!;
    setTab(next);
    document.getElementById(`tab-${next}`)?.focus();
  };

  const pickables = pick ? (pick.type === "wall" ? store.house.walls.map((w) => ({ id: w.id, label: objects.find((e) => e.id === w.id)!.label })) : store.house.rooms.map((r) => ({ id: r.id, label: r.name }))) : [];
  const selectionBar = selection && entry && spec && !playing && !panelOpen;

  return (
    <div className={panelOpen ? "workspace panel-open" : "workspace"}>
      {/* First in the page: one Tab from the top reaches the tool that starts everything. */}
      {!playing && <AddLauncher open={launcherOpen} onOpenChange={setLauncherOpen} onAdd={(entryId) => runPlan(planAdd(entryId, context()), entryId)} />}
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
          onOpenMaterial={openMaterials}
          tryMove={store.preview}
          commitMove={store.apply}
          theme={theme}
          navigation={navigation}
          device={device}
          onNavigation={chooseNavigation}
          onDevice={setDevice}
          insets={insets}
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
            onHelp={() => setHelp(true)}
            status={busy ? "The agent is working…" : "Saved in this browser"}
          />

          {pick && (
            <div className="pick-bar floating" role="group" aria-label={pick.prompt}>
              <Icon name="focus" size={16} />
              <span>{pick.prompt}: click it in the view, or choose</span>
              <select aria-label={pick.prompt} value="" onChange={(e) => e.target.value && onPicked(e.target.value)} autoFocus>
                <option value="">{pick.type === "wall" ? "a wall…" : "a room…"}</option>
                {pickables.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
              <button type="button" className="btn small" onClick={() => setPick(null)}>
                Cancel
              </button>
              {pickError && (
                <p className="error" role="alert">
                  {pickError}
                </p>
              )}
            </div>
          )}

          {notice && (
            <p className="toast" role="alert">
              <Icon name="warning" size={16} />
              {notice}
            </p>
          )}

          {selectionBar && (
            <div className="selection-bar floating" role="group" aria-label={`Selected: ${spec.title}`}>
              <span className="selection-name">
                <Icon name={entry.icon} size={16} />
                <strong>{entry.name}</strong>
                <span>{entry.meta}</span>
              </span>
              <button
                type="button"
                className="btn small"
                onClick={() => {
                  setTab("objects");
                  setPanelOpen(true);
                }}
              >
                Edit
              </button>
              {spec.slots.length > 0 && (
                <button type="button" className="icon-button" aria-label="Materials" title="Materials" onClick={() => openMaterials({ id: selection.id, slot: selection.slot ?? spec.slots[0]!.slot })}>
                  <Icon name="palette" />
                </button>
              )}
              <button type="button" className="icon-button" aria-label="Frame it in the view" title="Frame it (F)" onClick={() => view.current?.frame(selection.id)}>
                <Icon name="focus" />
              </button>
              <button type="button" className="icon-button tone-danger-ghost" aria-label="Delete it" title="Delete (Delete key)" disabled={busy} onClick={remove}>
                <Icon name="trash" />
              </button>
              <button type="button" className="icon-button" aria-label="Deselect" title="Deselect (Esc)" onClick={() => select(null)}>
                <Icon name="close" />
              </button>
            </div>
          )}
        </>
      )}

      {/* Floats over the canvas so opening or closing it never resizes the 3D view; read-only while playing. */}
      <aside ref={panel} className="panel floating" inert={playing} hidden={!panelOpen || playing} aria-label="Objects and agent">
        <div className="panel-tabs">
          <div className="tabs" role="tablist" aria-label="Panel" onKeyDown={onTabKey}>
            {TABS.map((name) => (
              <button
                key={name}
                id={`tab-${name}`}
                type="button"
                role="tab"
                className={`tab tab-${name}`}
                aria-selected={tab === name}
                aria-controls={`tabpanel-${name}`}
                tabIndex={tab === name ? 0 : -1}
                onClick={() => setTab(name)}
              >
                <Icon name={name} size={16} />
                {name === "objects" ? "Objects" : "Agent"}
                {name === "agent" && busy && <span className="tab-busy" aria-label="working" />}
              </button>
            ))}
          </div>
          <button type="button" className="icon-button panel-close" aria-label="Hide panel" title="Hide the panel" onClick={() => setPanelOpen(false)}>
            <Icon name="close" />
          </button>
        </div>
        {/* Both stay mounted so a running agent turn and its conversation survive a tab switch. */}
        <div className="tab-body" role="tabpanel" id="tabpanel-objects" aria-labelledby="tab-objects" hidden={tab !== "objects"}>
          {pickerSlot && selection && spec ? (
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
              onUndo={() => !busy && store.undo()}
              onClose={() => {
                setPreview(null);
                setMaterialSlot(null);
              }}
            />
          ) : (
            <ObjectsPanel
              store={store}
              catalogue={catalogue}
              selection={selection}
              onSelect={(next, from) => (from === "list" ? selectAndReveal(next) : select(next))}
              onPickMaterial={(slot) => openMaterials({ id: selection!.id, slot })}
              onFrame={(id) => view.current?.frame(id)}
            />
          )}
        </div>
        <div className="tab-body" role="tabpanel" id="tabpanel-agent" aria-labelledby="tab-agent" hidden={tab !== "agent"}>
          <AgentPanel
            store={store}
            selectedId={selection?.id ?? null}
            selectedLabel={entry?.name ?? null}
            onSelect={(id) => selectAndReveal(id ? { id } : null)}
            onBusy={setBusy}
            shown={panelOpen && tab === "agent"}
          />
        </div>
      </aside>

      {help && !playing && <HelpOverlay navigation={navigation} device={device} onNavigation={chooseNavigation} onClose={() => setHelp(false)} />}
    </div>
  );
}
