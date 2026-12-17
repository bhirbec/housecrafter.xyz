export * from './types.ts';
export { LIMITS, OPENING_MARGIN, createHouse, nextId, levelsByElevation, roofLevel, topLevel } from './house.ts';
export { SLOT_LABELS, SURFACE_SLOTS, checkMaterial, closestMaterials, createMaterialRegistry, findMaterial, resolveMaterial } from './materials.ts';
export type { MaterialInfo, MaterialRegistry, SurfaceSlot } from './materials.ts';
export { checkInput } from './schema.ts';
export type { JsonSchema, ObjectSchema } from './schema.ts';
export { roomPolygon, validateHouse } from './validate.ts';
export type { Issue } from './validate.ts';
export { createActions } from './actions/index.ts';
export type { Action, ActionContext, ActionRegistry } from './actions/index.ts';
export { SURFACE_GROUPS, groupSurfaces, summarize } from './actions/materials-queries.ts';
export type { ObjectSummary, SurfaceGroup } from './actions/materials-queries.ts';
export { designWarnings, wallSides } from './design.ts';
export type { DesignWarning } from './design.ts';
export { nearestOpeningOffset, openingSlots, wallClearance } from './openings.ts';
export { COMPASS, OUTDOORS, boundaries, faceDirection, findRoom, joins, roomLabel, touching, wallsBetween } from './relations.ts';
export type { Boundary, Compass } from './relations.ts';
export type { Span, WallClearance, WallJoint } from './openings.ts';
export {
  DESIGN_DOOR_ANGLE,
  ceilingHeight,
  chimneyParts,
  columnParts,
  fixtureParts,
  openingSolids,
  railingParts,
} from './solids.ts';
export type { Finish, LeafSolid, OpeningSolids, Part } from './solids.ts';
export { ROOF_THICKNESS, roofArea, roofFootprint, roofRise, roofSolid, storeyBands } from './roof.ts';
export type { GableEnd, PlanRect, RoofFootprint, RoofSolid, StoreyBand, Triangle } from './roof.ts';
export { PLANS, PLAN_KEYS, planSteps } from './plans.ts';
export type { Plan, PlanRoom, PlanStep } from './plans.ts';
export { History, runAction } from './history.ts';
export { deserialize, serialize } from './serialize.ts';
