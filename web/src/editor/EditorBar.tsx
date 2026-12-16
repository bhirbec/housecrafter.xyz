import { useEffect, useRef, useState } from "react";
import { SignOutButton } from "@clerk/react";
import { Link } from "react-router-dom";
import { currentTheme, setTheme, type Theme } from "../theme";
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
}

/** The editor's bar: it floats over the canvas with no band of its own, and only its controls take clicks. */
export function EditorBar(p: Props) {
  const [menu, setMenu] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [theme, setThemeState] = useState<Theme>(currentTheme);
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
    const items = [...(root.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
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

  const flip = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    setTheme(next);
    setThemeState(next);
  };

  return (
    <header className="editor-bar">
      <div className="bar-left">
        <div className="bar-menu" ref={root}>
          <button ref={trigger} type="button" className="icon-button floating" aria-haspopup="menu" aria-expanded={menu} aria-label="Housecrafter menu" onClick={() => setMenu((m) => !m)}>
            <Icon name="menu" />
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
                    Erase and start new
                  </button>
                </>
              ) : (
                <>
                  <Link role="menuitem" to="/">Home</Link>
                  <Link role="menuitem" to="/blog">Blog</Link>
                  <Link role="menuitem" to="/credits">Texture credits</Link>
                  <hr />
                  <button type="button" role="menuitem" onClick={() => setConfirming(true)}>
                    Start a new house…
                  </button>
                  <SignOutButton>
                    <button type="button" role="menuitem">Sign out</button>
                  </SignOutButton>
                </>
              )}
            </div>
          )}
        </div>
        <Link to="/" className="bar-brand floating">Housecrafter</Link>
        <div className="bar-group floating" role="group" aria-label="History">
          <button type="button" className="icon-button" aria-label="Undo" title="Undo (⌘Z)" disabled={!p.canUndo} onClick={p.onUndo}>
            <Icon name="undo" />
          </button>
          <button type="button" className="icon-button" aria-label="Redo" title="Redo (⇧⌘Z)" disabled={!p.canRedo} onClick={p.onRedo}>
            <Icon name="redo" />
          </button>
        </div>
      </div>

      <div className="bar-centre">
        <div className="segment floating" role="group" aria-label="View mode">
          <button type="button" aria-pressed={!p.plan} onClick={() => p.onPlan(false)}>3D</button>
          <button type="button" aria-pressed={p.plan} onClick={() => p.onPlan(true)} title="Straight down, roof and ceilings off">Plan</button>
        </div>
        <button type="button" className="play-button" disabled={!p.playable} title={p.playHint} onClick={p.onPlay}>
          <Icon name="play" />
          <span>Play</span>
        </button>
      </div>

      <div className="bar-right">
        <button type="button" className="icon-button floating" aria-label={theme === "dark" ? "Switch to the light theme" : "Switch to the dark theme"} title="Light / dark" onClick={flip}>
          <Icon name={theme === "dark" ? "sun" : "moon"} />
        </button>
        <button type="button" className="panel-toggle floating" aria-expanded={p.panelOpen} aria-label={p.panelOpen ? "Hide the Objects and Agent panel" : "Show the Objects and Agent panel"} onClick={p.onPanel}>
          <Icon name="panel" />
          <span>Objects · Agent</span>
        </button>
      </div>
    </header>
  );
}
