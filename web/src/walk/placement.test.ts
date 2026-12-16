import { describe, expect, it } from "vitest";
import { defaultSpot, refuseSpot, spotAt } from "./placement";
import { frontDoorHouse, twoRooms } from "./testHouse";

describe("placement", () => {
  const house = frontDoorHouse();

  it("suggests 1.5 m outside the front door, facing it, with that door to open", () => {
    const s = defaultSpot(house);
    expect(s.x).toBeCloseTo(2.05);
    expect(s.z).toBeCloseTo(5.6);
    expect(s.lookAt.x).toBeCloseTo(2.05);
    expect(s.lookAt.z).toBeCloseTo(4);
    expect(s.doorId).toBe("front_door");
    expect(refuseSpot(house, s)).toBeNull();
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

  it("faces a picked spot towards the nearest door", () => {
    expect(spotAt(house, { x: 2, z: 7 }).doorId).toBe("front_door");
    expect(spotAt(house, { x: 6, z: 2 }).doorId).toBe("inner_door");
  });

  it("falls back to the front of the house, facing its middle, with no outdoor door", () => {
    const s = defaultSpot(twoRooms());
    expect(s).toEqual({ x: 4, z: 6, lookAt: { x: 4, z: 2 }, doorId: null });
  });
});
