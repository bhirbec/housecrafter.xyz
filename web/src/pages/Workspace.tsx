import { Viewport } from "../Viewport";

export function Workspace() {
  return (
    <div className="workspace">
      <Viewport />
      <aside className="panel">
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected="true">Objects</button>
          <button role="tab" aria-selected="false" disabled title="Coming later">
            Agent <span className="soon">coming later</span>
          </button>
        </div>
        <div className="tab-body" role="tabpanel" aria-label="Objects">
          <ul className="object-list" />
          <p className="muted">No objects yet.</p>
        </div>
      </aside>
    </div>
  );
}
