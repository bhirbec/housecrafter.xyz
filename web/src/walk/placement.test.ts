import { describe, expect, it } from "vitest";
import type { House } from "@housecrafter/domain";
import { defaultSpot, refuseSpot, type Spot } from "./placement";
import { frontDoorHouse, twoRooms } from "./testHouse";

/** Outside the walls' box, clear of everything, and facing back towards the house. */
function expectOutsideFacing(house: House, s: Spot) {
  const xs = house.walls.flatMap((w) => [w.start.x, w.end.x]);
  const zs = house.walls.flatMap((w) => [w.start.z, w.end.z]);
  const out = Math.max(Math.min(...xs) - s.x, s.x - Math.max(...xs), Math.min(...zs) - s.z, s.z - Math.max(...zs));
  expect(out).toBeGreaterThanOrEqual(1.5);
  expect(out).toBeLessThanOrEqual(2.2);
  expect(refuseSpot(house, s)).toBeNull();
  const middle = { x: (Math.min(...xs) + Math.max(...xs)) / 2, z: (Math.min(...zs) + Math.max(...zs)) / 2 };
  const facing = (s.lookAt.x - s.x) * (middle.x - s.x) + (s.lookAt.z - s.z) * (middle.z - s.z);
  expect(facing).toBeGreaterThan(0);
}

describe("placement", () => {
  const house = frontDoorHouse();

  it("drops the character 1.75 m outside the front door, facing it, with that door to open", () => {
    const s = defaultSpot(house);
    expect(s).toEqual({ x: expect.closeTo(2.05), z: expect.closeTo(5.85), lookAt: { x: expect.closeTo(2.05), z: expect.closeTo(4) }, doorId: "front_door" });
    expectOutsideFacing(house, s);
    expect(defaultSpot(house)).toEqual(s);
  });

  it("has a clear straight walk from the spot up to the door", () => {
    const s = defaultSpot(house);
    for (let z = s.z; z > 4 + 0.1 + 0.3; z -= 0.1) expect(refuseSpot(house, { x: s.x, z })).toBeNull();
    expect(refuseSpot(house, { x: s.x, z: 3.5 })).toBeNull();
  });

  it("steps further out when something stands on the first choice", () => {
    const blocked: House = { ...house, fixtures: [...house.fixtures, { id: "bench", roomId: "room_1", kind: "countertop", position: { x: 2.05, z: 5.85 }, rotation: 0, size: { width: 0.4, depth: 0.4, height: 0.5 } }] };
    const s = defaultSpot(blocked);
    expect(s.z).toBeCloseTo(6.6);
    expect(refuseSpot(blocked, s)).toBeNull();
  });

  it("with no outdoor door, stands in front of the house (+z), facing its middle", () => {
    const h = twoRooms();
    const s = defaultSpot(h);
    expect(s).toEqual({ x: 4, z: expect.closeTo(5.85), lookAt: { x: 4, z: 2 }, doorId: null });
    expectOutsideFacing(h, s);
  });

  it("accepts open floor indoors and out", () => {
    expect(refuseSpot(house, { x: 2.5, z: 2 })).toBeNull();
    expect(refuseSpot(house, { x: 10, z: 10 })).toBeNull();
    // Beside the turned countertop: 0.8 m from its middle across its 0.6 m depth.
    expect(refuseSpot(house, { x: 6.8, z: 2.5 })).toBeNull();
  });

  it("refuses walls, furniture and stairs with a short reason", () => {
    expect(refuseSpot(house, { x: 2, z: 4.05 })).toBe("Too close to a wall");
    expect(refuseSpot(house, { x: 4.3, z: 1 })).toBe("Too close to a wall");
    // Along the countertop's 2 m length, which runs along z once turned 90°.
    expect(refuseSpot(house, { x: 6, z: 3.3 })).toBe("Inside the countertop");
    expect(refuseSpot(house, { x: 1, z: 2 })).toBe("On the stairs");
  });
});
