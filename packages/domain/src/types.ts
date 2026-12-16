// House model. Lengths in metres, angles in degrees; Y is up and the ground plan is X/Z.
// Objects reference each other by id, never by copy.

export type Id = string;
export type MaterialRef = string;

export interface Point2 {
  x: number;
  z: number;
}

export interface Level {
  id: Id;
  name: string;
  /** Floor height above ground. */
  elevation: number;
  /** Floor-to-floor height; walls on the level are at most this tall. */
  height: number;
}

export interface Wall {
  id: Id;
  levelId: Id;
  /** Centre line from start to end. */
  start: Point2;
  end: Point2;
  thickness: number;
  height: number;
  /** Left and right as seen walking from start to end. */
  materials: { left?: MaterialRef; right?: MaterialRef };
}

export const ROOM_USAGES = [
  'living',
  'kitchen',
  'dining',
  'bedroom',
  'bathroom',
  'office',
  'hall',
  'storage',
  'garage',
  'other',
] as const;
export type RoomUsage = (typeof ROOM_USAGES)[number];

export interface Room {
  id: Id;
  levelId: Id;
  name: string;
  usage: RoomUsage;
  /** Walls forming one closed loop on the room's level. */
  wallIds: Id[];
  floorMaterial?: MaterialRef;
  ceilingMaterial?: MaterialRef;
}

interface OpeningBase {
  id: Id;
  wallId: Id;
  /** Distance along the wall from its start to the opening's near edge. */
  offset: number;
  width: number;
  height: number;
}

export interface Door extends OpeningBase {
  kind: 'door';
  hinge: 'left' | 'right';
  /** `in` opens towards the wall's left side, `out` towards its right side. */
  swing: 'in' | 'out';
  materials: { frame?: MaterialRef; leaf?: MaterialRef };
}

export interface Window extends OpeningBase {
  kind: 'window';
  /** Height of the bottom of the window above the floor. */
  sill: number;
  materials: { frame?: MaterialRef };
}

export type Opening = Door | Window;

export interface Roof {
  id: Id;
  /** Always the highest level with walls (`roofLevel`): the roof sits on its walls. */
  levelId: Id;
  shape: 'flat' | 'gable';
  pitch: number;
  overhang: number;
  material?: MaterialRef;
}

export interface Stair {
  id: Id;
  fromLevelId: Id;
  /** The level directly above `fromLevelId`. */
  toLevelId: Id;
  /** Centre of the bottom step's front edge. */
  position: Point2;
  /** Rotation about Y; at 0 the stair climbs towards +Z. */
  rotation: number;
  width: number;
  /** Horizontal length of the flight. */
  run: number;
  material?: MaterialRef;
}

export const FIXTURE_KINDS = ['countertop', 'sink', 'washbasin', 'shower', 'bathtub'] as const;
export type FixtureKind = (typeof FIXTURE_KINDS)[number];

export interface Size3 {
  /** Along the fixture's local X. */
  width: number;
  /** Along the fixture's local Z. */
  depth: number;
  height: number;
}

export interface Fixture {
  id: Id;
  roomId: Id;
  kind: FixtureKind;
  /** Centre of the footprint on the room's floor. */
  position: Point2;
  /** Rotation about Y, same convention as Three.js `rotation.y`. */
  rotation: number;
  size: Size3;
  material?: MaterialRef;
}

export interface House {
  schemaVersion: 1;
  levels: Level[];
  walls: Wall[];
  rooms: Room[];
  openings: Opening[];
  roofs: Roof[];
  stairs: Stair[];
  fixtures: Fixture[];
}

export type ObjectType = 'level' | 'wall' | 'room' | 'opening' | 'roof' | 'stair' | 'fixture';

export type ErrorCode = 'invalid_input' | 'not_found' | 'out_of_range' | 'conflict' | 'unsupported';

export interface ActionError {
  code: ErrorCode;
  message: string;
  field?: string;
}

export interface Change {
  text: string;
  ids: Id[];
}

export interface ActionSuccess {
  ok: true;
  state: House;
  changes: Change[];
  select?: Id[];
  /** What a read action (get_house, list_objects, validate_house) returns. */
  data?: unknown;
}

export interface ActionFailure {
  ok: false;
  error: ActionError;
}

export type ActionResult = ActionSuccess | ActionFailure;
