import { describe, expect, it, vi } from "vitest";
import { createPlay } from "./play";
import type { MountWalk } from "./session";
import { frontDoorHouse } from "./testHouse";

function fakeMount() {
  const walk = { dispose: vi.fn(), contextLost: vi.fn(), setOpen: vi.fn(() => true) };
  const mount = vi.fn<MountWalk>(() => ({
    dispose: walk.dispose,
    doors: [{ id: "front_door", setOpen: walk.setOpen }],
    fps: { renderer: { forceContextLoss: walk.contextLost, domElement: { remove() {} } } },
  }));
  return { walk, mount, load: () => Promise.resolve(mount) };
}

const container = {} as HTMLElement;

describe("play", () => {
  it("Play → place → walk → Esc: refuses a wall, enters at the door, then disposes and exits", async () => {
    const house = frontDoorHouse();
    const before = structuredClone(house);
    const f = fakeMount();
    const onExit = vi.fn();
    const play = createPlay(house, f.load, onExit);

    expect(play.phase).toBe("place");
    expect(play.place({ x: 2, z: 4.05 })).toBe("Too close to a wall");
    expect(play.phase).toBe("place");
    expect(play.place()).toBeNull();
    expect(play.phase).toBe("walk");

    expect(await play.enter(container)).toBe(true);
    const options = f.mount.mock.calls[0]![2];
    expect(options.spawn!.position.x).toBeCloseTo(2.05);
    expect(options.spawn!.position.z).toBeCloseTo(5.6);
    expect(f.walk.setOpen).toHaveBeenCalledWith(true);

    // The first Esc only frees the captured mouse.
    play.escape(true);
    expect(f.walk.dispose).not.toHaveBeenCalled();
    play.escape(false);
    expect(f.walk.dispose).toHaveBeenCalledOnce();
    expect(f.walk.contextLost).toHaveBeenCalledOnce();
    expect(play.mounted).toBe(false);
    expect(play.phase).toBe("over");
    expect(onExit).toHaveBeenCalledOnce();
    play.exit();
    expect(onExit).toHaveBeenCalledOnce();
    expect(house).toEqual(before);
  });

  it("Esc while placing leaves without loading the walk", () => {
    const f = fakeMount();
    const onExit = vi.fn();
    const play = createPlay(frontDoorHouse(), f.load, onExit);
    play.escape(false);
    expect(onExit).toHaveBeenCalledOnce();
    expect(f.mount).not.toHaveBeenCalled();
  });
});
