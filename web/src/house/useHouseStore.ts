import { useCallback, useMemo, useState } from "react";
import {
  History,
  createActions,
  createHouse,
  deserialize,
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
  undo(): void;
  canUndo: boolean;
  reset(): void;
  /** Why the saved house could not be loaded, if it could not. */
  loadError: ActionError | null;
}

function load(key: string): { house: House; error: ActionError | null } {
  const saved = localStorage.getItem(key);
  if (saved === null) return { house: createHouse(), error: null };
  const r = deserialize(saved);
  return r.ok ? { house: r.house, error: null } : { house: createHouse(), error: r.error };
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
      if (result.ok) commit(history.state);
      return result;
    },
    [history, commit, catalogue],
  );

  const undo = useCallback(() => {
    if (history.undo()) commit(history.state);
  }, [history, commit]);

  const reset = useCallback(() => {
    const fresh = new History(actions, createHouse());
    setHistory(fresh);
    commit(fresh.state);
  }, [actions, commit]);

  return { house, apply, undo, canUndo: history.canUndo, reset, loadError: initial.error };
}
