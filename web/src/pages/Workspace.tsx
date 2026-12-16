import { useState } from "react";
import { useAuth } from "@clerk/react";
import { Viewport } from "../Viewport";
import { AgentPanel } from "../agent/AgentPanel";
import { textureCatalogue } from "../house/materials";
import { useHouseStore } from "../house/useHouseStore";
import { ObjectsPanel } from "../panel/ObjectsPanel";
import { listObjects } from "../panel/specs";
import { PlayView } from "../walk/PlayView";
import { WALK_DISABLED_HINT, canWalk } from "../walk/session";

/** The signed-in account's editor; keyed by user so a second account starts from its own save. */
export function Workspace() {
  const { userId } = useAuth();
  if (!userId) return null;
  return <Editor key={userId} userId={userId} />;
}

export function Editor({ userId }: { userId: string }) {
  const catalogue = textureCatalogue;
  const store = useHouseStore(userId, catalogue);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<"objects" | "agent">("objects");
  const [playing, setPlaying] = useState(false);
  const [panelOpen, setPanelOpen] = useState(() => !matchMedia("(max-width: 720px)").matches);
  const playable = canWalk(store.house);
  const selected = selectedId && listObjects(store.house).some((e) => e.id === selectedId) ? selectedId : null;

  return (
    <div className="workspace">
      <div className="stage">
        <Viewport house={store.house} catalogue={catalogue} selectedId={selected} onSelect={setSelectedId} />
        {playing ? (
          <PlayView house={store.house} onExit={() => setPlaying(false)} />
        ) : (
          <button className="play-button" disabled={!playable} title={playable ? "Drop a character and walk through the house" : WALK_DISABLED_HINT} onClick={() => setPlaying(true)}>
            ▶ Play
          </button>
        )}
      </div>
      {!playing && (
        <button className="panel-toggle" aria-expanded={panelOpen} onClick={() => setPanelOpen((o) => !o)}>
          {panelOpen ? "Hide panel" : "Objects · Agent"}
        </button>
      )}
      {/* Floats over the canvas so opening or closing it never resizes the 3D view; read-only while playing. */}
      <aside className="panel" inert={playing} hidden={!panelOpen || playing}>
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === "objects"} onClick={() => setTab("objects")}>Objects</button>
          <button role="tab" aria-selected={tab === "agent"} onClick={() => setTab("agent")}>Agent</button>
          <button className="panel-close" aria-label="Hide panel" onClick={() => setPanelOpen(false)}>×</button>
        </div>
        {/* Both stay mounted so a running agent turn and its conversation survive a tab switch. */}
        <div className="tab-body" role="tabpanel" aria-label="Objects" hidden={tab !== "objects"}>
          <ObjectsPanel store={store} catalogue={catalogue} selectedId={selected} onSelect={setSelectedId} />
        </div>
        <div className="tab-body" role="tabpanel" aria-label="Agent" hidden={tab !== "agent"}>
          <AgentPanel store={store} selectedId={selected} onSelect={setSelectedId} />
        </div>
      </aside>
    </div>
  );
}
