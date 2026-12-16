import type { ActionRegistry } from './actions/index.ts';
import type { ActionResult, House } from './types.ts';

/** Runs the action named `name`; an unknown name is an `unsupported` failure. */
export function runAction(actions: ActionRegistry, state: House, name: string, input: unknown): ActionResult {
  const action = actions[name];
  if (!action) return { ok: false, error: { code: 'unsupported', message: `Unknown action ${name}`, field: 'name' } };
  return action.run(state, input);
}

/**
 * Undo/redo over immutable house states. Every action that changes the house is one undo step,
 * except inside a group (one agent turn), which undoes as a single step. Groups nest: an edit that
 * groups its own follow-up actions inside a turn still belongs to the turn's step.
 */
export class History {
  private past: House[] = [];
  private future: House[] = [];
  private groupStart: House | null = null;
  private depth = 0;

  constructor(
    private readonly actions: ActionRegistry,
    private current: House,
  ) {}

  get state(): House {
    return this.current;
  }

  get canUndo(): boolean {
    return this.past.length > 0 || (this.groupStart !== null && this.groupStart !== this.current);
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  apply(name: string, input: unknown): ActionResult {
    const result = runAction(this.actions, this.current, name, input);
    if (result.ok && result.state !== this.current) {
      if (this.groupStart === null) this.past.push(this.current);
      this.future = [];
      this.current = result.state;
    }
    return result;
  }

  beginGroup(): void {
    if (this.depth++ === 0) this.groupStart = this.current;
  }

  endGroup(): void {
    if (this.depth === 0 || --this.depth > 0) return;
    if (this.groupStart !== null && this.groupStart !== this.current) this.past.push(this.groupStart);
    this.groupStart = null;
  }

  /** Undo and redo act on whole steps: a group still open is closed first. */
  private closeGroups(): void {
    if (this.depth > 0) {
      this.depth = 1;
      this.endGroup();
    }
  }

  /** Runs `fn` as one undo step, even when it throws. */
  group<T>(fn: () => T): T {
    this.beginGroup();
    try {
      return fn();
    } finally {
      this.endGroup();
    }
  }

  undo(): boolean {
    this.closeGroups();
    const previous = this.past.pop();
    if (!previous) return false;
    this.future.push(this.current);
    this.current = previous;
    return true;
  }

  redo(): boolean {
    this.closeGroups();
    const next = this.future.pop();
    if (!next) return false;
    this.past.push(this.current);
    this.current = next;
    return true;
  }
}
