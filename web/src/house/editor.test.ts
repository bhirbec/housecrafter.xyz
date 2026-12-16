import { createActions, createHouse, runAction, type ActionResult, type House } from "@housecrafter/domain";
import { describe, expect, it } from "vitest";
import { moveOf } from "./moves";
import { ADD_GROUPS, planAdd, type AddContext, type AddPlan } from "./placement";

const actions = createActions();
function build(steps: [string, unknown][], from: House = createHouse()): House {
  return steps.reduce((h, [name, input]) => {
    const r = runAction(actions, h, name, input);
    if (!r.ok) throw new Error(`${name}: ${r.error.message}`);
    return r.state;
  }, from);
}
const ctx = (house: House, selectedId: string | null = null, centre = { x: 2, z: 2 }): AddContext => ({
  house,
  selectedId,
  centre,
  attempt: (name, input) => runAction(actions, house, name, input),
});
const run = (house: House, plan: AddPlan): ActionResult => {
  if (plan.kind !== "run") throw new Error(`expected an action, got ${plan.kind}`);
  return runAction(actions, house, plan.action, plan.input);
};

/** A 4 × 4 m living room and a 3 × 4 m bathroom beside it. */
const home = () =>
  build([
    ["add_room", { name: "Living", usage: "living", rect: { x: 0, z: 0, width: 4, depth: 4 } }],
    ["add_room", { name: "Bath", usage: "bathroom", rect: { x: 4, z: 0, width: 3, depth: 4 } }],
  ]);

describe("launcher placement", () => {
  it("offers every entry in a category, and every entry adds something on a furnished house", () => {
    expect(ADD_GROUPS.map((g) => g.label)).toEqual(["Structure", "Doors & windows", "Roof", "Stairs & railings", "Kitchen", "Bathroom"]);
    let house = build([["add_level", {}]], home());
    for (const entry of ADD_GROUPS.flatMap((g) => g.entries)) {
      const selected = entry.id === "door" || entry.id === "window" ? house.walls[0]!.id : null;
      const plan = planAdd(entry.id, ctx(house, selected));
      // A level on top is refused once a roof is on: that refusal is the action's own.
      if (entry.id === "level" || entry.id === "stair") continue;
      const r = run(house, plan);
      expect(r.ok, `${entry.id}: ${r.ok ? "" : r.error.message}`).toBe(true);
      if (r.ok) house = r.state;
    }
    expect(house.fixtures.map((f) => f.kind)).toEqual(["countertop", "sink", "cabinet", "washbasin", "shower", "bathtub", "wc"]);
    expect([house.columns.length, house.railings.length, house.chimneys.length, house.roofs.length]).toEqual([1, 2, 1, 1]);
  });

  it("puts a door on the selected wall, asks for a wall without one, and says so when there is none", () => {
    const house = home();
    const wall = house.walls[0]!;
    const plan = planAdd("door", ctx(house, wall.id));
    expect(plan).toMatchObject({ kind: "run", action: "add_door", input: { wallId: wall.id, offset: 1.55 } });
    expect(planAdd("window", ctx(house))).toMatchObject({ kind: "pick", type: "wall" });
    expect(planAdd("door", ctx(createHouse()))).toMatchObject({ kind: "error", message: expect.stringContaining("Add a wall or a room first") });
  });

  it("stands a fixture with its back to a wall of the room that suits it, facing in", () => {
    const house = home();
    const r = run(house, planAdd("wc", ctx(house)));
    if (!r.ok) throw new Error(r.error.message);
    const wc = r.state.fixtures[0]!;
    // The bathroom, not the first room; the action backs it onto a wall there.
    expect(wc.roomId).toBe(house.rooms.find((x) => x.usage === "bathroom")!.id);
    const gaps = [wc.position.x - 4, 7 - wc.position.x, wc.position.z, 4 - wc.position.z];
    expect(Math.min(...gaps)).toBeCloseTo(0.47);
    expect(planAdd("wc", ctx(createHouse()))).toMatchObject({ kind: "error" });
  });

  it("adds a room beside the house instead of on top of it", () => {
    const house = home();
    const r = run(house, planAdd("room", ctx(house, null, { x: 2, z: 2 })));
    if (!r.ok) throw new Error(r.error.message);
    const added = r.state.rooms.at(-1)!;
    expect(r.state.walls.length).toBeLessThan(house.walls.length + 4);
    expect(added.wallIds.some((id) => house.walls.some((w) => w.id === id))).toBe(true);
  });

  it("reshapes the roof that is there instead of replacing it", () => {
    const house = build([["set_roof", { shape: "gable", pitch: 30, overhang: 0.4 }]], home());
    const r = run(house, planAdd("roof-hip", ctx(house)));
    expect(r.ok && r.state.roofs).toMatchObject([{ id: "roof_1", shape: "hip", pitch: 30, overhang: 0.4 }]);
    expect(planAdd("roof-flat", ctx(home()))).toMatchObject({ action: "set_roof", input: { shape: "flat" } });
  });

  it("hands the action's own refusal back when nothing fits", () => {
    const house = home();
    const r = run(house, planAdd("chimney", ctx(house)));
    expect(r.ok ? "" : r.error.message).toMatch(/set a roof first/);
    const stair = run(house, planAdd("stair", ctx(house)));
    expect(stair.ok ? "" : stair.error.message).toMatch(/add a level first/);
  });
});

describe("dragging", () => {
  it("slides an opening along its wall in 5 cm steps and leaves the checking to the action", () => {
    const house = build([["add_door", { wallId: "wall_1", offset: 1 }]], home());
    const move = moveOf(house, "door_1")!;
    // wall_1 runs along +x: a drag of 0.52 m along it and 3 m off it moves the door 0.5 m.
    expect(move).toMatchObject({ action: "update_opening", wall: { dir: { x: 1, z: 0 } } });
    expect(move.input({ x: 0.52, z: 3 })).toEqual({ id: "door_1", offset: 1.5 });
    expect(runAction(actions, house, move.action, move.input({ x: 0.52, z: 0 })).ok).toBe(true);
    const refused = runAction(actions, house, move.action, move.input({ x: 2, z: 0 }));
    expect(refused.ok ? "" : refused.error.message).toMatch(/clear of the corner/);
    expect(move.ghost({ x: 2, z: 0 })).toMatchObject({ center: [3.45, 1.05, 0], size: [0.9, 2.1, expect.closeTo(0.28)] });
    // Dragged past the wall's end it stops there, and the refusal names the corner.
    expect(move.input({ x: 9, z: 0 })).toEqual({ id: "door_1", offset: 3.1 });
    expect(move.input({ x: -9, z: 0 })).toEqual({ id: "door_1", offset: 0 });
  });

  it("moves a fixture over the floor and into the room it is dropped in", () => {
    const house = build([["add_fixture", { roomId: "room_1", kind: "countertop", position: { x: 2, z: 2 } }]], home());
    const move = moveOf(house, "fixture_1")!;
    expect(move.input({ x: 0.5, z: -0.5 })).toEqual({ id: "fixture_1", position: { x: 2.5, z: 1.5 } });
    expect(move.input({ x: 3.5, z: 0 })).toEqual({ id: "fixture_1", position: { x: 5.5, z: 2 }, roomId: "room_2" });
    const through = runAction(actions, house, move.action, move.input({ x: 2, z: 0 }));
    expect(through.ok ? "" : through.error.message).toMatch(/not inside room|goes through wall/);
  });

  it("slides a wall square to itself, taking the joined walls along", () => {
    const house = home();
    const wall = house.walls.find((w) => w.start.x === 7 && w.end.x === 7)!;
    const move = moveOf(house, wall.id)!;
    const r = runAction(actions, house, move.action, move.input({ x: 1.04, z: 5 }));
    if (!r.ok) throw new Error(r.error.message);
    expect(r.state.walls.filter((w) => w.start.x === 8 || w.end.x === 8)).toHaveLength(3);
    expect(moveOf(house, "room_1")).toBeNull();
  });
});
