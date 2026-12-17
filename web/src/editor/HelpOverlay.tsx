import { useEffect, useRef } from "react";
import { NAVIGATION_KEYS, type Device, type Navigation } from "../scene/navigation";
import { MOD } from "./EditorBar";
import { Icon } from "./icons";

interface Props {
  navigation: Navigation;
  device: Device;
  onNavigation(next: Navigation): void;
  onClose(): void;
}

const KEYS: [string, string][] = [
  [`${MOD}Z, ${MOD === "⌘" ? "⇧⌘Z" : "Ctrl+Shift+Z"}`, "Undo, redo (an agent request is one step)"],
  ["Click, double-click", "Select an object and its surface; open that surface's materials"],
  ["Esc", "Close what is open, then deselect"],
  ["Delete or Backspace", "Delete the selected object"],
  ["F", "Frame the selection, or the house"],
  ["Home", "Fit the whole house"],
  ["?", "This list"],
  ["Enter, Shift+Enter", "In the agent's box: send, new line"],
];

/** Every key and gesture, with the device the wheel is read for, which a browser cannot always tell. */
export function HelpOverlay({ navigation, device, onNavigation, onClose }: Props) {
  const dialog = useRef<HTMLElement>(null);
  const shown: Device = navigation === "auto" ? device : navigation;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    return () => before?.focus?.();
  }, []);

  return (
    <div className="overlay" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <section
        ref={dialog}
        className="help floating"
        role="dialog"
        aria-modal="true"
        aria-label="Shortcuts and navigation"
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.stopPropagation();
          onClose();
        }}
      >
        <header className="help-head">
          <h2>Shortcuts and navigation</h2>
          <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>

        <div className="help-nav">
          <h3>Move the view with</h3>
          <div className="segment" role="radiogroup" aria-label="Navigate with">
            {(["auto", "trackpad", "mouse"] as const).map((name) => (
              <button key={name} type="button" role="radio" aria-checked={navigation === name} onClick={() => onNavigation(name)}>
                {name !== "auto" && <Icon name={name} size={16} />}
                {name === "auto" ? `Auto (${device})` : name === "trackpad" ? "Trackpad" : "Mouse"}
              </button>
            ))}
          </div>
        </div>
        <dl className="keys">
          {NAVIGATION_KEYS[shown].map(([keys, does]) => (
            <div key={keys}>
              <dt>{keys}</dt>
              <dd>{does}</dd>
            </div>
          ))}
          <div>
            <dt>One finger, two fingers</dt>
            <dd>On a touch screen: orbit; pinch to zoom and slide to pan</dd>
          </div>
        </dl>
        <p className="help-note">
          Auto takes a Mac's wheel for its trackpad and another computer's for a mouse, then believes what the wheel gives away: a pinch or a diagonal swipe is a trackpad, a wheel's click a mouse.
          Pick the device if it guesses wrong. Gestures over the panels scroll the panels, never the view.
        </p>

        <h3>Keys</h3>
        <dl className="keys">
          {KEYS.map(([keys, does]) => (
            <div key={keys}>
              <dt>{keys}</dt>
              <dd>{does}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
