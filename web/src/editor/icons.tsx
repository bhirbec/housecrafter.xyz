const PATHS: Record<string, string> = {
  plus: "M12 5v14M5 12h14",
  "chevron-right": "M9 6l6 6-6 6",
  "chevron-down": "M6 9l6 6 6-6",
  "chevron-left": "M15 6l-6 6 6 6",
  menu: "M4 7h16M4 12h16M4 17h16",
  logo: "M3 11.5L12 4l9 7.5M5.5 9.5V20h13V9.5M10 20v-5h4v5",
  undo: "M9 7L4 12l5 5M4 12h11a5 5 0 0 1 0 10h-2",
  redo: "M15 7l5 5-5 5M20 12H9a5 5 0 0 0 0 10h2",
  play: "M8 5l11 7-11 7z",
  panel: "M4 5h16v14H4zM14 5v14",
  close: "M6 6l12 12M18 6L6 18",
  sun: "M12 4V2M12 22v-2M4 12H2M22 12h-2M5.6 5.6L4.2 4.2M19.8 19.8l-1.4-1.4M5.6 18.4l-1.4 1.4M19.8 4.2l-1.4 1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
  moon: "M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z",
  check: "M5 12l5 5 9-10",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
  trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13",
  fit: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5M9 9h6v6H9z",
  "view-top": "M5 5h14v14H5zM9 9h6v6H9z",
  "view-front": "M4 20h16M6 20V9l6-4 6 4v11M10 20v-5h4v5",
  grid: "M4 4h16v16H4zM4 9.3h16M4 14.6h16M9.3 4v16M14.6 4v16",
  trackpad: "M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM9 9v6M15 9v6",
  mouse: "M12 3a5 5 0 0 1 5 5v8a5 5 0 0 1-10 0V8a5 5 0 0 1 5-5zM12 3v6",
  help: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9.5 9.5a2.5 2.5 0 1 1 4 2c-.9.6-1.5 1.1-1.5 2.2M12 17h.01",
  objects: "M12 4l9 5-9 5-9-5zM3 14l9 5 9-5",
  agent: "M4 5h16v11h-9l-5 4v-4H4z",
  send: "M12 19V5M5.5 11.5L12 5l6.5 6.5",
  stop: "M7 7h10v10H7z",
  palette: "M12 3a9 9 0 1 0 0 18c1.1 0 1.5-.8 1.5-1.6 0-.5-.2-.9-.5-1.2-.3-.3-.5-.8-.5-1.2 0-1 .8-1.5 1.8-1.5H16a5 5 0 0 0 5-5c0-4.4-4-7.5-9-7.5zM7.5 11.5h.01M10.5 7.5h.01M15.5 8.5h.01",
  focus: "M12 3v4M12 17v4M3 12h4M17 12h4M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  warning: "M12 3.5l9.5 16.5h-19zM12 10v4.5M12 17.5h.01",
  "check-circle": "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 12.5l2.7 2.7L16 10",
  "x-circle": "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9 9l6 6M15 9l-6 6",
  info: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v6M12 7.5h.01",
  tool: "M14.7 6.3a4 4 0 0 0-5.3 5.3L4 17v3h3l5.4-5.4a4 4 0 0 0 5.3-5.3l-2.4 2.4-2.6-.6-.6-2.6z",
  level: "M4 8l8-4 8 4-8 4zM4 12l8 4 8-4M4 16l8 4 8-4",
  room: "M4 4h16v16H4zM4 12h7M11 4v4M11 12v8",
  wall: "M3 7h18v10H3zM3 12h18M8 7v5M15 7v5M11 12v5M18 12v5",
  door: "M7 21V4h10v17M4 21h16M14 12v1",
  window: "M5 4h14v16H5zM12 4v16M5 12h14",
  column: "M8 4h8M8 20h8M10 4v16M14 4v16",
  railing: "M3 8h18M3 20h18M6 8v12M10 8v12M14 8v12M18 8v12",
  "sign-out": "M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10",
  "new-house": "M6 3h8l4 4v14H6zM14 3v4h4M12 11v6M9 14h6",
  keyboard: "M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M7 14h10",
  "add-structure": "M4 20V9l8-5 8 5v11zM4 20h16",
  "add-openings": "M7 21V4h10v17M4 21h16M14 12v1",
  "add-roof": "M3 13l9-8 9 8M6 11v9h12v-9",
  "add-stairs": "M4 20h4v-4h4v-4h4V8h4",
  "add-kitchen": "M4 10h16v10H4zM4 10V6h16v4M9 14h6",
  "add-bathroom": "M4 12h16v3a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM7 12V6a2 2 0 0 1 4 0",
};

const FILLED = new Set(["stop", "play"]);

/** A 24 px line icon; decorative, so the control it sits in carries the label. */
export function Icon({ name, size = 18 }: { name: string; size?: number }) {
  const filled = FILLED.has(name);
  return (
    <svg className="icon" viewBox="0 0 24 24" width={size} height={size} fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={PATHS[name] ?? PATHS.plus} />
    </svg>
  );
}
