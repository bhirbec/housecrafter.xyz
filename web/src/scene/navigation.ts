/**
 * How a wheel event turns, slides and zooms the 3D view: MilliSketch's mapping (its `lib/navigation.ts`), after
 * Blender's keymap on a Mac. A trackpad's two fingers orbit, with Shift or Alt they pan, a pinch or Ctrl/⌘ zooms; a
 * mouse's wheel zooms and with Shift pans. A wheel event does not say which device sent it, so `senseDevice` reads
 * what an event gives away and the setting can name the device when that is not enough.
 */

export type Device = "trackpad" | "mouse";
/** The setting: a device named, or `auto`, which starts from the platform's usual one and senses the rest. */
export type Navigation = Device | "auto";

export const NAVIGATION_KEY = "housecrafter-navigation";

export const validNavigation = (value: unknown): Navigation | null => (value === "trackpad" || value === "mouse" || value === "auto" ? value : null);

export function readNavigation(): Navigation {
  try {
    return validNavigation(localStorage.getItem(NAVIGATION_KEY)) ?? "auto";
  } catch {
    return "auto";
  }
}

export function saveNavigation(value: Navigation): void {
  try {
    localStorage.setItem(NAVIGATION_KEY, value);
  } catch {
    // Private mode: the choice lasts for this page only.
  }
}

/** What `auto` takes the wheel for until an event says otherwise: a Mac's trackpad, a mouse elsewhere. */
export const defaultDevice = (platform: string): Device => (/Mac|iPhone|iPad|iPod/i.test(platform) ? "trackpad" : "mouse");

export interface WheelLike {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  /** Safari alone: whether macOS's natural scrolling turned the deltas against the fingers. */
  webkitDirectionInvertedFromDevice?: boolean;
}

/** One click of a mouse wheel on macOS in Chromium and WebKit: 0.1 of a 40 px line in 16.16 fixed point. A trackpad's deltas never land on its multiples. */
export const MAC_WHEEL_CLICK = 4.000244140625;

const isWheelClick = (delta: number): boolean => {
  const clicks = delta / MAC_WHEEL_CLICK;
  return Math.round(clicks) !== 0 && Math.abs(clicks - Math.round(clicks)) < 1e-6;
};

/**
 * The device an event gives away, or null: lines or pages are a wheel's notches; Ctrl set with no Control key held
 * is a pinch; two axes in one event are two fingers; a multiple of macOS's wheel click is a mouse.
 */
export function senseDevice(event: WheelLike, controlHeld: boolean): Device | null {
  if (event.deltaMode !== 0) return "mouse";
  if (event.ctrlKey && !controlHeld) return "trackpad";
  if (event.deltaX !== 0 && event.deltaY !== 0) return "trackpad";
  if (event.deltaX === 0 && isWheelClick(event.deltaY)) return "mouse";
  return null;
}

export const nextDevice = (sensed: Device, event: WheelLike, controlHeld: boolean): Device => senseDevice(event, controlHeld) ?? sensed;

/** The pixels a wheel event stands for, whatever unit it came in. */
export function wheelPixels(event: WheelLike): [number, number] {
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1;
  return [event.deltaX * unit, event.deltaY * unit];
}

/** `dx`, `dy`: the pixels of a drag that would do the same, the scene following the pointer; `factor` multiplies the distance to the orbit's centre. */
export type WheelAction = { kind: "zoom"; factor: number } | { kind: "orbit"; dx: number; dy: number } | { kind: "pan"; dx: number; dy: number };

// Chromium reports a pinch as a Ctrl wheel of about 100·ln(scale), so this keeps the house under the fingers; a wheel's notch is 100 px on Windows.
const PINCH_PER_PX = 0.01;
const WHEEL_PER_PX = 0.0015;

/**
 * What a wheel event does on `device`. `plan`: the plan view does not orbit, so two fingers pan there.
 * `controlHeld` tells a pinch (Ctrl set by the browser) from Ctrl held over two fingers.
 */
export function wheelAction(event: WheelLike, device: Device, { plan = false, controlHeld = false } = {}): WheelAction {
  const [dx, dy] = wheelPixels(event);
  if (event.ctrlKey || event.metaKey || (device === "mouse" && !event.shiftKey)) {
    const rate = event.ctrlKey && !controlHeld ? PINCH_PER_PX : WHEEL_PER_PX;
    return { kind: "zoom", factor: Math.exp(Math.max(-100, Math.min(100, dy)) * rate) };
  }
  if (device === "mouse") return { kind: "pan", dx: -(dx || dy), dy: 0 };
  const sign = event.webkitDirectionInvertedFromDevice === false ? 1 : -1;
  if (plan || event.shiftKey || event.altKey) return { kind: "pan", dx: sign * dx, dy: sign * dy };
  return { kind: "orbit", dx: sign * dx, dy: sign * dy };
}

/** What each way of navigating does, for the help overlay. */
export const NAVIGATION_KEYS: Record<Device, [string, string][]> = {
  trackpad: [
    ["Two fingers", "Orbit (pan in Plan)"],
    ["Pinch, or ⌘/Ctrl + two fingers", "Zoom towards the pointer"],
    ["Shift or Alt + two fingers", "Pan"],
    ["Click and drag", "Orbit; on the selected object, move it"],
    ["Shift + drag, or right drag", "Pan"],
  ],
  mouse: [
    ["Wheel", "Zoom towards the pointer"],
    ["Shift + wheel", "Pan"],
    ["Left or middle drag", "Orbit (pan in Plan); on the selected object, move it"],
    ["Right drag, or Shift + drag", "Pan"],
  ],
};
