import { useCallback, useMemo, useState } from "react";
import {
  History,
  createActions,
  createHouse,
  deserialize,
  runAction,
  serialize,
  type ActionError,
  type ActionResult,
  type House,
} from "@housecrafter/domain";
import { houseStorageKey } from "../storage";
import { defaultMaterials } from "./defaults";
import type { MaterialCatalogue } from "./materials";

export interface HouseStore {
  house: House;
  /**
   * Runs one registry action, then `apply_material` for the starting materials of any surface it
   * created; together they are one undo step, and on success the house is saved.
   */
  apply(name: string, input: unknown): ActionResult;
  /** What `apply` would answer, starting materials included, without touching the house, the history or the save. */
  preview(name: string, input: unknown): ActionResult;
  /** Runs `fn` as one undo step, however many edits it applies: an agent turn. */
  turn<T>(fn: () => Promise<T>): Promise<T>;
  undo(): void;
  redo(): void;
  canUndo: boolean;
  canRedo: boolean;
  reset(): void;
  /** Why the saved house could not be loaded, if it could not. */
  loadError: ActionError | null;
}

function load(key: string): { house: House; error: ActionError | null } {
  const saved = localStorage.getItem(key);
  if (saved === null) return { house: createHouse(), error: null };
  const r = deserialize(saved);
  if (r.ok) return { house: r.house, error: null };
  // The next edit saves over this key: keep what could not be read where it can be recovered.
  localStorage.setItem(`${key}:unreadable`, saved);
  return { house: createHouse(), error: r.error };
}

/** The signed-in account's house: every change goes through the domain action registry. */
export function useHouseStore(userId: string, catalogue: MaterialCatalogue): HouseStore {
  const key = houseStorageKey(userId);
  const actions = useMemo(() => createActions({ materials: catalogue.registry }), [catalogue]);
  const [initial] = useState(() => load(key));
  const [history, setHistory] = useState(() => new History(actions, initial.house));
  const [house, setHouse] = useState(initial.house);

  const commit = useCallback(
    (next: House) => {
      localStorage.setItem(key, serialize(next));
      setHouse(next);
    },
    [key],
  );

  const apply = useCallback(
    (name: string, input: unknown) => {
      const before = history.state;
      const result = history.group(() => {
        const r = history.apply(name, input);
        if (r.ok) for (const m of defaultMaterials(before, history.state, catalogue)) history.apply("apply_material", m);
        return r;
      });
      if (result.ok && history.state !== before) commit(history.state);
      return result.ok ? { ...result, state: history.state } : result;
    },
    [history, commit, catalogue],
  );

  const preview = useCallback(
    (name: string, input: unknown) => {
      const result = runAction(actions, history.state, name, input);
      if (!result.ok) return result;
      let state = result.state;
      for (const m of defaultMaterials(history.state, state, catalogue)) {
        const r = runAction(actions, state, "apply_material", m);
        if (r.ok) state = r.state;
      }
      return { ...result, state };
    },
    [actions, history, catalogue],
  );

  const turn = useCallback(
    async <T,>(fn: () => Promise<T>) => {
      history.beginGroup();
      try {
        return await fn();
      } finally {
        history.endGroup();
        setHouse(history.state);
      }
    },
    [history],
  );

  const undo = useCallback(() => {
    if (history.undo()) commit(history.state);
  }, [history, commit]);

  const redo = useCallback(() => {
    if (history.redo()) commit(history.state);
  }, [history, commit]);

  const reset = useCallback(() => {
    const fresh = new History(actions, createHouse());
    setHistory(fresh);
    commit(fresh.state);
  }, [actions, commit]);

  return { house, apply, preview, turn, undo, redo, canUndo: history.canUndo, canRedo: history.canRedo, reset, loadError: initial.error };
}
