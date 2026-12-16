import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { ADD_GROUPS } from "../house/placement";
import { Icon } from "./icons";

interface Props {
  open: boolean;
  onOpenChange(open: boolean): void;
  /** Adds the entry; answers the sentence to show when it could not, or null when it is done. */
  onAdd(entryId: string): string | null;
}

interface Row {
  key: string;
  level: 1 | 2;
  /** Its category, for an entry. */
  parent?: string;
  label: string;
  hint?: string;
  size: number;
  index: number;
}

/**
 * The floating "Add" button and its menu: a tree of categories that open one at a time onto the
 * objects they hold. It opens on click, tap or Enter/Space, never on hover; arrows move through it,
 * Enter adds, Esc closes and hands focus back to the button.
 */
export function AddLauncher({ open, onOpenChange, onAdd }: Props) {
  const [expanded, setExpanded] = useState<string | null>(ADD_GROUPS[0]!.id);
  const [active, setActive] = useState<string>(ADD_GROUPS[0]!.id);
  const [error, setError] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const tree = useRef<HTMLDivElement>(null);

  const rows: Row[] = ADD_GROUPS.flatMap((g, gi) => [
    { key: g.id, level: 1 as const, label: g.label, size: ADD_GROUPS.length, index: gi + 1 },
    ...(expanded === g.id ? g.entries.map((e, ei) => ({ key: e.id, level: 2 as const, parent: g.id, label: e.label, hint: e.hint, size: g.entries.length, index: ei + 1 })) : []),
  ]);

  const close = (refocus: boolean) => {
    onOpenChange(false);
    setError(null);
    if (refocus) trigger.current?.focus();
  };

  // Focus follows the active row, so arrow keys and screen readers move together.
  useLayoutEffect(() => {
    if (open) tree.current?.querySelector<HTMLElement>(`[data-key="${active}"]`)?.focus();
  }, [open, active, expanded]);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) close(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  });

  const activate = (row: Row) => {
    setActive(row.key);
    if (row.level === 1) {
      setExpanded(expanded === row.key ? null : row.key);
      setError(null);
      return;
    }
    const failure = onAdd(row.key);
    if (failure) setError(failure);
    else close(true);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const at = rows.findIndex((r) => r.key === active);
    const row = rows[at];
    if (!row) return;
    const go = (r: Row | undefined) => r && setActive(r.key);
    switch (e.key) {
      case "ArrowDown":
        go(rows[Math.min(rows.length - 1, at + 1)]);
        break;
      case "ArrowUp":
        go(rows[Math.max(0, at - 1)]);
        break;
      case "Home":
        go(rows[0]);
        break;
      case "End":
        go(rows.at(-1));
        break;
      case "ArrowRight":
        if (row.level === 1 && expanded !== row.key) setExpanded(row.key);
        else if (row.level === 1) go(rows[at + 1]);
        break;
      case "ArrowLeft":
        if (row.level === 2) setActive(row.parent!);
        else if (expanded === row.key) setExpanded(null);
        break;
      case "Enter":
      case " ":
        activate(row);
        break;
      case "Escape":
        close(true);
        break;
      case "Tab":
        // One tab stop: leaving the tree closes it rather than stranding it open behind the focus.
        close(false);
        return;
      default:
        return;
    }
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div className="launcher" ref={root}>
      <button
        ref={trigger}
        type="button"
        className="tool-button launcher-button"
        aria-haspopup="tree"
        aria-expanded={open}
        aria-controls="add-object-tree"
        title="Add an object"
        onClick={() => (open ? close(false) : onOpenChange(true))}
      >
        <Icon name="plus" />
        <span>Add</span>
      </button>
      {open && (
        <div className="launcher-menu floating">
          <div id="add-object-tree" ref={tree} role="tree" aria-label="Add an object" onKeyDown={onKeyDown}>
            {rows.map((row) => (
              <div
                key={row.key}
                role="treeitem"
                data-key={row.key}
                aria-level={row.level}
                aria-setsize={row.size}
                aria-posinset={row.index}
                aria-expanded={row.level === 1 ? expanded === row.key : undefined}
                aria-selected={false}
                tabIndex={row.key === active ? 0 : -1}
                className={row.level === 1 ? "launcher-group" : "launcher-entry"}
                onClick={() => activate(row)}
              >
                {row.level === 1 ? <Icon name={expanded === row.key ? "chevron-down" : "chevron-right"} /> : <Icon name={`add-${row.parent}`} />}
                <span className="launcher-label">{row.label}</span>
                {row.hint && <span className="launcher-hint">{row.hint}</span>}
              </div>
            ))}
          </div>
          {error && (
            <p className="launcher-error" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
