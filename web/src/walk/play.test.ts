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
  it("Play → walk → Esc: enters straight away outside the front door, facing it, then disposes and exits", async () => {
    const house = frontDoorHouse();
    const before = structuredClone(house);
    const f = fakeMount();
    const onExit = vi.fn();
    const play = createPlay(house, f.load, onExit);

    expect(play.phase).toBe("walk");
    expect(await play.enter(container)).toBe(true);
    const options = f.mount.mock.calls[0]![2];
    expect(options.spawn!.position.x).toBeCloseTo(2.05);
    expect(options.spawn!.position.z).toBeCloseTo(5.85);
    expect(options.spawn!.lookAt.z).toBeCloseTo(4);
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

  it("Exit before the walk mounts leaves without mounting it", async () => {
    const f = fakeMount();
    const onExit = vi.fn();
    const play = createPlay(frontDoorHouse(), f.load, onExit);
    play.exit();
    expect(onExit).toHaveBeenCalledOnce();
    expect(await play.enter(container)).toBe(false);
    expect(f.mount).not.toHaveBeenCalled();
  });
});
