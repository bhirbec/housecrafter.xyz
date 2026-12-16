export * from './types.ts';
export { LIMITS, OPENING_MARGIN, createHouse, nextId, levelsByElevation, roofLevel, topLevel } from './house.ts';
export { SLOT_LABELS, SURFACE_SLOTS, checkMaterial, createMaterialRegistry } from './materials.ts';
export type { MaterialInfo, MaterialRegistry, SurfaceSlot } from './materials.ts';
export { checkInput } from './schema.ts';
export type { JsonSchema, ObjectSchema } from './schema.ts';
export { roomPolygon, validateHouse } from './validate.ts';
export type { Issue } from './validate.ts';
export { createActions } from './actions/index.ts';
export type { Action, ActionContext, ActionRegistry } from './actions/index.ts';
export { summarize } from './actions/materials-queries.ts';
export type { ObjectSummary } from './actions/materials-queries.ts';
export { FIXTURE_SIZES } from './actions/roof-stairs-fixtures.ts';
export { designWarnings, openingSides, wallSides } from './design.ts';
export type { DesignWarning } from './design.ts';
export { nearestOpeningOffset, openingClearanceIssue, openingEnds, openingSlots, wallClearance } from './openings.ts';
export type { Span, WallClearance, WallJoint } from './openings.ts';
export {
  DESIGN_DOOR_ANGLE,
  FRAME_DEPTH,
  FRAME_WIDTH,
  ceilingHeight,
  chimneyParts,
  columnParts,
  fixtureParts,
  openingSolids,
  railingParts,
  roofFootprint,
  roofRise,
  roofSolid,
} from './solids.ts';
export type { Finish, LeafSolid, OpeningSolids, Part, RoofFootprint, RoofSolid } from './solids.ts';
export { History, runAction } from './history.ts';
export { deserialize, serialize } from './serialize.ts';
