import type { Theme } from "../theme";

/** What the 3D view draws with in a theme: a neutral studio, so the house's own materials carry the colour. */
export interface ScenePalette {
  /** Background at the top of the view and at the horizon, which the ground fades into. */
  sky: string;
  horizon: string;
  ground: string;
  gridMinor: string;
  gridMajor: string;
  /** Hemisphere light's colour from below. */
  bounce: string;
  /** Outline and tint of what is selected: the interface's accent. */
  selected: string;
  hover: string;
  valid: string;
  refused: string;
}

export const SCENE_PALETTES: Record<Theme, ScenePalette> = {
  dark: {
    sky: "#111316",
    horizon: "#262a2f",
    ground: "#1d2024",
    gridMinor: "#2c3036",
    gridMajor: "#434951",
    bounce: "#3a3c40",
    selected: "#ff7a1a",
    hover: "#ffffff",
    valid: "#5fd38a",
    refused: "#ff5a4a",
  },
  light: {
    sky: "#f3f4f5",
    horizon: "#dde1e5",
    ground: "#d8dcdf",
    gridMinor: "#c3c8cd",
    gridMajor: "#a5acb3",
    bounce: "#8a8a86",
    selected: "#f26a0c",
    hover: "#ffffff",
    valid: "#23824a",
    refused: "#d4301f",
  },
};
