import { useEffect, useRef, useState } from "react";
import { SignOutButton } from "@clerk/react";
import { Link } from "react-router-dom";
import { setTheme, useTheme } from "../theme";
import { Icon } from "./icons";

interface Props {
  canUndo: boolean;
  canRedo: boolean;
  onUndo(): void;
  onRedo(): void;
  onReset(): void;
  plan: boolean;
  onPlan(plan: boolean): void;
  playable: boolean;
  playHint: string;
  onPlay(): void;
  panelOpen: boolean;
  onPanel(): void;
  onHelp(): void;
  /** What the house's last save says, next to the name. */
  status: string;
}

export const MOD = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+";

/** The editor's top bar: it floats over the canvas with no band of its own, and only its controls take clicks. */
export function EditorBar(p: Props) {
  const [menu, setMenu] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const theme = useTheme();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!menu) {
      setConfirming(false);
      return;
    }
    root.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [menu, confirming]);

  const onMenuKey = (e: React.KeyboardEvent) => {
    const items = [...(root.current?.querySelectorAll<HTMLElement>("[role=menuitem], [role=menuitemradio]") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape") {
      setMenu(false);
      trigger.current?.focus();
    } else if (e.key === "ArrowDown") items[(at + 1) % items.length]?.focus();
    else if (e.key === "ArrowUp") items[(at - 1 + items.length) % items.length]?.focus();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <header className="editor-bar">
      <div className="bar-left">
        <div className="bar-menu" ref={root}>
          <button ref={trigger} type="button" className="brand-button floating" aria-haspopup="menu" aria-expanded={menu} aria-label="Housecrafter menu" title="Menu" onClick={() => setMenu((m) => !m)}>
            <Icon name="logo" size={20} />
            <Icon name="chevron-down" size={14} />
          </button>
          {menu && (
            <div className="menu floating" role="menu" aria-label="Housecrafter" onKeyDown={onMenuKey}>
              {confirming ? (
                <>
                  {/* Asked here, not in a browser dialog: the house it erases is the only copy. */}
                  <p className="menu-ask">Erase this house and start from an empty one? Undo cannot bring it back.</p>
                  <button type="button" role="menuitem" onClick={() => setConfirming(false)}>
                    Keep my house
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="menu-danger"
                    onClick={() => {
                      setMenu(false);
                      p.onReset();
                    }}
                  >
                    <Icon name="trash" size={16} />
                    Erase and start new
                  </button>
                </>
              ) : (
                <>
                  <Link role="menuitem" to="/" className="menu-brand" title="Housecrafter's home page">
                    <Icon name="logo" size={18} />
                    <span>Housecrafter</span>
                  </Link>
                  <hr />
                  <button type="button" role="menuitem" onClick={() => setConfirming(true)}>
                    <Icon name="new-house" size={16} />
                    Start a new house…
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenu(false);
                      p.onHelp();
                    }}
                  >
                    <Icon name="keyboard" size={16} />
                    Shortcuts and navigation
                    <kbd>?</kbd>
                  </button>
                  <div className="menu-row" role="group" aria-label="Theme">
                    <span>Theme</span>
                    <div className="segment small">
                      {(["light", "dark"] as const).map((t) => (
                        <button key={t} type="button" role="menuitemradio" aria-checked={theme === t} onClick={() => setTheme(t)}>
                          {t === "light" ? "Light" : "Dark"}
                        </button>
                      ))}
                    </div>
                  </div>
                  <hr />
                  <SignOutButton>
                    <button type="button" role="menuitem">
                      <Icon name="sign-out" size={16} />
                      Sign out
                    </button>
                  </SignOutButton>
                </>
              )}
            </div>
          )}
        </div>
        <p className="bar-title floating">
          <strong>Housecrafter</strong>
          <span>{p.status}</span>
        </p>
      </div>

      <div className="bar-centre">
        <div className="segment floating" role="group" aria-label="View mode">
          <button type="button" aria-pressed={!p.plan} onClick={() => p.onPlan(false)} title="Orbit the house in 3D">
            3D
          </button>
          <button type="button" aria-pressed={p.plan} onClick={() => p.onPlan(true)} title="Straight down, roof and ceilings off">
            Plan
          </button>
        </div>
        <button type="button" className="play-button floating" disabled={!p.playable} title={p.playHint} onClick={p.onPlay}>
          <Icon name="play" size={14} />
          <span>Play</span>
        </button>
      </div>

      <div className="bar-right">
        <div className="bar-group floating" role="group" aria-label="History">
          <button type="button" className="icon-button" aria-label="Undo" title={`Undo (${MOD}Z)`} disabled={!p.canUndo} onClick={p.onUndo}>
            <Icon name="undo" />
          </button>
          <button type="button" className="icon-button" aria-label="Redo" title={`Redo (${MOD === "⌘" ? "⇧⌘" : "Ctrl+Shift+"}Z)`} disabled={!p.canRedo} onClick={p.onRedo}>
            <Icon name="redo" />
          </button>
        </div>
        <button type="button" className="icon-button floating hide-narrow" aria-label="Shortcuts and navigation" title="Shortcuts and navigation (?)" onClick={p.onHelp}>
          <Icon name="help" />
        </button>
        <button
          type="button"
          className="icon-button floating hide-narrow"
          aria-label={theme === "dark" ? "Switch to the light theme" : "Switch to the dark theme"}
          title="Light / dark"
          onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
        >
          <Icon name={theme === "dark" ? "sun" : "moon"} />
        </button>
        <button
          type="button"
          className="panel-toggle floating"
          aria-expanded={p.panelOpen}
          aria-label={p.panelOpen ? "Hide the Objects and Agent panel" : "Show the Objects and Agent panel"}
          title={p.panelOpen ? "Hide the panel" : "Show the panel"}
          onClick={p.onPanel}
        >
          <Icon name="panel" />
          <span>Objects · Agent</span>
        </button>
      </div>
    </header>
  );
}
