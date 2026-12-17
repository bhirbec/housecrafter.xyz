import type { Action, ActionContext } from './common.ts';
import {
  addChimney,
  addColumn,
  addRailing,
  deleteChimney,
  deleteColumn,
  deleteRailing,
  updateChimney,
  updateColumn,
  updateRailing,
} from './elements.ts';
import { applyMaterial, applyMaterialToGroup, getHouse, listMaterials, listObjects, validateHouseAction } from './materials-queries.ts';
import { addDoor, addWindow, deleteOpening, updateOpening } from './openings.ts';
import {
  addFixture,
  addStair,
  deleteFixture,
  deleteStair,
  removeRoof,
  setRoof,
  updateFixture,
  updateRoof,
  updateStair,
} from './roof-stairs-fixtures.ts';
import { startFromPlan } from './plans.ts';
import { addRoom, deleteRoom, updateRoom } from './rooms.ts';
import { addLevel, addWall, deleteLevel, deleteWall, updateLevel, updateWall } from './structure.ts';

export type { Action, ActionContext } from './common.ts';

const DEFINITIONS = [
  startFromPlan,
  addLevel,
  updateLevel,
  deleteLevel,
  addWall,
  updateWall,
  deleteWall,
  addRoom,
  updateRoom,
  deleteRoom,
  addDoor,
  addWindow,
  updateOpening,
  deleteOpening,
  setRoof,
  updateRoof,
  removeRoof,
  addStair,
  updateStair,
  deleteStair,
  addFixture,
  updateFixture,
  deleteFixture,
  addColumn,
  updateColumn,
  deleteColumn,
  addRailing,
  updateRailing,
  deleteRailing,
  addChimney,
  updateChimney,
  deleteChimney,
  listMaterials,
  applyMaterial,
  applyMaterialToGroup,
  getHouse,
  listObjects,
  validateHouseAction,
];

export type ActionRegistry = Readonly<Record<string, Action>>;

/** Every action, keyed by name, bound to the caller's material catalogue. */
export function createActions(ctx: ActionContext = {}): ActionRegistry {
  return Object.freeze(Object.fromEntries(DEFINITIONS.map((def) => def(ctx)).map((a) => [a.name, a])));
}
