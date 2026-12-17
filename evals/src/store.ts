// The editor's house store without React: one action, then the starting materials of whatever it
// created (web/src/house/useHouseStore.ts `apply`), so a house built here is dressed like one built in /app.
import { History, createActions, createHouse, type ActionResult, type House } from '@housecrafter/domain';
import { defaultMaterials } from '../../web/src/house/defaults.ts';
import { textureCatalogue } from '../../web/src/house/materials.ts';

export const actions = createActions({ materials: textureCatalogue.registry });

/** The four members of `History` that `runTurn` drives, applied the way the editor applies them. */
export class AppHistory {
  private readonly history: History;

  constructor(initial: House = createHouse()) {
    this.history = new History(actions, initial);
  }

  get state(): House {
    return this.history.state;
  }

  apply(name: string, input: unknown): ActionResult {
    const before = this.history.state;
    const result = this.history.group(() => {
      const r = this.history.apply(name, input);
      if (r.ok) for (const m of defaultMaterials(before, this.history.state, textureCatalogue)) this.history.apply('apply_material', m);
      return r;
    });
    return result.ok ? { ...result, state: this.history.state } : result;
  }

  beginGroup(): void {
    this.history.beginGroup();
  }

  endGroup(): void {
    this.history.endGroup();
  }
}

/** Applies `name` and throws when the house refuses it: fixtures are meant to build. */
export function must(history: AppHistory, name: string, input: unknown): ActionResult & { ok: true } {
  const r = history.apply(name, input);
  if (!r.ok) throw new Error(`${name} ${JSON.stringify(input)} refused: ${r.error.code} ${r.error.message}`);
  return r;
}
