import { describe, expect, it } from "vitest";
import { MAC_WHEEL_CLICK, defaultDevice, senseDevice, wheelAction, type WheelLike } from "./navigation";

const wheel = (over: Partial<WheelLike>): WheelLike => ({ deltaX: 0, deltaY: 0, deltaMode: 0, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...over });

describe("wheel navigation (MilliSketch's mapping)", () => {
  it("orbits with a trackpad's two fingers, the scene following them, and pans with Shift or Alt", () => {
    expect(wheelAction(wheel({ deltaX: 12, deltaY: -5 }), "trackpad")).toEqual({ kind: "orbit", dx: -12, dy: 5 });
    expect(wheelAction(wheel({ deltaX: 12, deltaY: -5, shiftKey: true }), "trackpad")).toEqual({ kind: "pan", dx: -12, dy: 5 });
    expect(wheelAction(wheel({ deltaY: 8, altKey: true }), "trackpad")).toMatchObject({ kind: "pan" });
    // Safari says when natural scrolling is off; the scene still follows the fingers.
    expect(wheelAction(wheel({ deltaX: 12, webkitDirectionInvertedFromDevice: false }), "trackpad")).toMatchObject({ kind: "orbit", dx: 12 });
  });

  it("pans with two fingers in the plan, which does not orbit", () => {
    expect(wheelAction(wheel({ deltaX: 3, deltaY: 4 }), "trackpad", { plan: true })).toEqual({ kind: "pan", dx: -3, dy: -4 });
  });

  it("zooms on a pinch, faster than on a wheel, in and out by the same factor", () => {
    const pinchIn = wheelAction(wheel({ deltaY: -10, ctrlKey: true }), "trackpad");
    const pinchOut = wheelAction(wheel({ deltaY: 10, ctrlKey: true }), "trackpad");
    if (pinchIn.kind !== "zoom" || pinchOut.kind !== "zoom") throw new Error("a pinch zooms");
    expect(pinchIn.factor).toBeLessThan(1);
    expect(pinchIn.factor * pinchOut.factor).toBeCloseTo(1);
    const held = wheelAction(wheel({ deltaY: -10, ctrlKey: true }), "trackpad", { controlHeld: true });
    if (held.kind !== "zoom") throw new Error("Ctrl with two fingers zooms");
    expect(held.factor).toBeGreaterThan(pinchIn.factor);
    expect(wheelAction(wheel({ deltaY: -4, metaKey: true }), "trackpad")).toMatchObject({ kind: "zoom" });
  });

  it("zooms with a mouse's wheel, pans with Shift, and caps a notch", () => {
    const notch = wheelAction(wheel({ deltaY: 100 }), "mouse");
    if (notch.kind !== "zoom") throw new Error("a wheel zooms");
    expect(notch.factor).toBeGreaterThan(1.1);
    expect(notch.factor).toBeLessThan(1.25);
    expect(wheelAction(wheel({ deltaY: 5000 }), "mouse")).toEqual(wheelAction(wheel({ deltaY: 100 }), "mouse"));
    // Chrome turns a Shift wheel sideways.
    expect(wheelAction(wheel({ deltaX: 40, shiftKey: true }), "mouse")).toEqual({ kind: "pan", dx: -40, dy: 0 });
    expect(wheelAction(wheel({ deltaY: 3, deltaMode: 1 }), "mouse")).toMatchObject({ kind: "zoom" });
  });

  it("senses the device from what an event gives away, and nothing from a plain vertical scroll", () => {
    expect(senseDevice(wheel({ deltaY: 3, deltaMode: 1 }), false)).toBe("mouse");
    expect(senseDevice(wheel({ deltaY: 2, ctrlKey: true }), false)).toBe("trackpad");
    expect(senseDevice(wheel({ deltaY: 2, ctrlKey: true }), true)).toBeNull();
    expect(senseDevice(wheel({ deltaX: 1, deltaY: 2 }), false)).toBe("trackpad");
    expect(senseDevice(wheel({ deltaY: 3 * MAC_WHEEL_CLICK }), false)).toBe("mouse");
    expect(senseDevice(wheel({ deltaY: 7 }), false)).toBeNull();
    expect(defaultDevice("MacIntel")).toBe("trackpad");
    expect(defaultDevice("Win32")).toBe("mouse");
  });
});
