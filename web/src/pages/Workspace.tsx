import { useState } from "react";
import { useAuth } from "@clerk/react";
import { Viewport } from "../Viewport";
import { placeholderCatalogue } from "../house/materials";
import { useHouseStore } from "../house/useHouseStore";
import { ObjectsPanel } from "../panel/ObjectsPanel";
import { listObjects } from "../panel/specs";

/** The signed-in account's editor; keyed by user so a second account starts from its own save. */
export function Workspace() {
  const { userId } = useAuth();
  if (!userId) return null;
  return <Editor key={userId} userId={userId} />;
}

export function Editor({ userId }: { userId: string }) {
  const catalogue = placeholderCatalogue;
  const store = useHouseStore(userId, catalogue);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = selectedId && listObjects(store.house).some((e) => e.id === selectedId) ? selectedId : null;

  return (
    <div className="workspace">
      <Viewport house={store.house} catalogue={catalogue} selectedId={selected} onSelect={setSelectedId} />
      <aside className="panel">
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected="true">Objects</button>
          <button role="tab" aria-selected="false" disabled title="Coming later">
            Agent <span className="soon">coming later</span>
          </button>
        </div>
        <div className="tab-body" role="tabpanel" aria-label="Objects">
          <ObjectsPanel store={store} catalogue={catalogue} selectedId={selected} onSelect={setSelectedId} />
        </div>
      </aside>
    </div>
  );
}
