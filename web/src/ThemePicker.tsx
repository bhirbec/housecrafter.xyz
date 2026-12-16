import { useState } from "react";
import { currentTheme, setTheme, type Theme } from "./theme";

const THEMES: { id: Theme; label: string }[] = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
];

export function ThemePicker() {
  const [theme, setState] = useState<Theme>(currentTheme);
  return (
    <div className="theme-picker" role="group" aria-label="Theme">
      {THEMES.map((t) => (
        <button
          key={t.id}
          type="button"
          aria-pressed={theme === t.id}
          onClick={() => {
            setTheme(t.id);
            setState(t.id);
          }}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}
