// @vitest-environment happy-dom
import { StrictMode, act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { AgentPanel } from "./AgentPanel";
import type { AgentStore } from "./turn";

vi.mock("@clerk/react", () => ({ useAuth: () => ({ getToken: async () => null }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => vi.restoreAllMocks());

it("mounts and unmounts in StrictMode when scrollIntoView returns a Promise", () => {
  // Current Chrome returns a Promise here; an effect that returned it crashed React's cleanup.
  vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => Promise.resolve() as unknown as void);
  const consoleError = vi.spyOn(console, "error");
  const errors: unknown[] = [];
  const root = createRoot(document.createElement("div"), {
    onUncaughtError: (error) => errors.push(error),
    onCaughtError: (error) => errors.push(error),
  });
  const store = { house: {}, apply: () => ({ ok: false }) } as unknown as AgentStore;

  act(() =>
    root.render(
      <StrictMode>
        <AgentPanel store={store} selectedId={null} onSelect={() => {}} />
      </StrictMode>,
    ),
  );
  act(() => root.unmount());

  expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
  expect(errors).toEqual([]);
  expect(consoleError).not.toHaveBeenCalled();
});
