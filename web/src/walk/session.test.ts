import { createHouse, type House } from "@housecrafter/domain";
import { describe, expect, it, vi } from "vitest";
import { canWalk, createWalkSession, type MountWalk } from "./session";

/** A mount that records every walk it makes and whether each was disposed and its context dropped. */
function fakeMount() {
  const walks: { dispose: ReturnType<typeof vi.fn>; contextLost: ReturnType<typeof vi.fn> }[] = [];
  const mount = vi.fn<MountWalk>(() => {
    const w = { dispose: vi.fn(), contextLost: vi.fn() };
    walks.push(w);
    return { dispose: w.dispose, doors: [], fps: { renderer: { forceContextLoss: w.contextLost, domElement: { remove() {} } } } };
  });
  return { mount, walks, load: () => Promise.resolve(mount) };
}

const container = {} as HTMLElement;
const house = createHouse();

describe("walk session", () => {
  it("mounts on the house with the served textures and fully disposes on stop", async () => {
    const f = fakeMount();
    const session = createWalkSession(f.load);
    expect(await session.start(container, house)).toBe(true);
    expect(f.mount).toHaveBeenCalledWith(container, house, { textureBaseUrl: "/textures" });
    expect(session.mounted).toBe(true);
    session.stop();
    expect(f.walks[0]!.dispose).toHaveBeenCalledOnce();
    expect(f.walks[0]!.contextLost).toHaveBeenCalledOnce();
    expect(session.mounted).toBe(false);
    session.stop();
    expect(f.walks[0]!.dispose).toHaveBeenCalledOnce();
  });

  it("keeps one walk alive however often it toggles", async () => {
    const f = fakeMount();
    const session = createWalkSession(f.load);
    for (let i = 0; i < 20; i++) {
      await session.start(container, house);
      session.stop();
    }
    await session.start(container, house);
    await session.start(container, house);
    expect(f.walks).toHaveLength(22);
    expect(f.walks.slice(0, 21).every((w) => w.dispose.mock.calls.length === 1 && w.contextLost.mock.calls.length === 1)).toBe(true);
    expect(f.walks[21]!.dispose).not.toHaveBeenCalled();
  });

  it("does not mount when stopped before the package has loaded", async () => {
    const f = fakeMount();
    let release!: (m: MountWalk) => void;
    const session = createWalkSession(() => new Promise((r) => (release = r)));
    const started = session.start(container, house);
    session.stop();
    release(f.mount);
    expect(await started).toBe(false);
    expect(f.mount).not.toHaveBeenCalled();
    expect(session.mounted).toBe(false);
  });

  it("is disabled on a house with no walls", () => {
    expect(canWalk(house)).toBe(false);
    const walled = { ...house, walls: [{} as House["walls"][number]] };
    expect(canWalk(walled)).toBe(true);
  });
});
