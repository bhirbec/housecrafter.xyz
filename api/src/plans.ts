// The example plans the model is shown. Kept as data, not prose, so the evaluation suite can build
// each one through the house's own actions and hold it to the checks it is meant to teach.

export interface PlanRoom {
  name: string;
  usage: string;
  /** x, z, width, depth in metres; the front of the house is +z. */
  rect: [number, number, number, number];
  /** 2 for a room of the upper storey. */
  storey?: 2;
}

export interface Plan {
  key: string;
  title: string;
  rooms: PlanRoom[];
  /** The room the front door opens into. */
  entry: string;
  /** Pairs of rooms joined by a door. On two storeys a name is "Bathroom" downstairs and "Bathroom up" upstairs. */
  doors: [string, string][];
  /** Where a stair starts on the ground floor, and its turn in degrees (90 climbs along +x). */
  stair?: { x: number; z: number; rotation: number };
}

export const PLANS: Plan[] = [
  {
    key: "A",
    title: "One bedroom, 8 by 7",
    rooms: [
      { name: "Living room", usage: "living", rect: [0, 3, 5.5, 4] },
      { name: "Kitchen", usage: "kitchen", rect: [5.5, 3, 2.5, 4] },
      { name: "Bedroom", usage: "bedroom", rect: [0, 0, 4, 3] },
      { name: "Hall", usage: "hall", rect: [4, 0, 1.5, 3] },
      { name: "Bathroom", usage: "bathroom", rect: [5.5, 0, 2.5, 3] },
    ],
    entry: "Living room",
    doors: [["Living room", "Kitchen"], ["Living room", "Hall"], ["Hall", "Bedroom"], ["Hall", "Bathroom"]],
  },
  {
    key: "B",
    title: "Three bedrooms, 12 by 9.5",
    rooms: [
      { name: "Bedroom 1", usage: "bedroom", rect: [0, 0, 3.5, 4] },
      { name: "Bedroom 2", usage: "bedroom", rect: [3.5, 0, 3.5, 4] },
      { name: "Bathroom", usage: "bathroom", rect: [7, 0, 2, 4] },
      { name: "Bedroom 3", usage: "bedroom", rect: [9, 0, 3, 4] },
      { name: "Corridor", usage: "hall", rect: [0, 4, 12, 1.2] },
      { name: "Living room", usage: "living", rect: [0, 5.2, 5, 4.3] },
      { name: "Entry hall", usage: "hall", rect: [5, 5.2, 1.6, 4.3] },
      { name: "Kitchen", usage: "kitchen", rect: [6.6, 5.2, 5.4, 4.3] },
    ],
    entry: "Entry hall",
    doors: [["Entry hall", "Living room"], ["Entry hall", "Kitchen"], ["Entry hall", "Corridor"], ["Corridor", "Bedroom 1"], ["Corridor", "Bedroom 2"], ["Corridor", "Bathroom"], ["Corridor", "Bedroom 3"]],
  },
  {
    key: "C",
    title: "Four bedrooms and two bathrooms, 15 by 9.7",
    rooms: [
      { name: "Bedroom 1", usage: "bedroom", rect: [0, 0, 3.5, 4] },
      { name: "Bedroom 2", usage: "bedroom", rect: [3.5, 0, 3.5, 4] },
      { name: "Bathroom 1", usage: "bathroom", rect: [7, 0, 2.5, 4] },
      { name: "Bedroom 3", usage: "bedroom", rect: [9.5, 0, 3.5, 4] },
      { name: "Bathroom 2", usage: "bathroom", rect: [13, 0, 2, 4] },
      { name: "Corridor", usage: "hall", rect: [0, 4, 15, 1.2] },
      { name: "Living room", usage: "living", rect: [0, 5.2, 5.5, 4.5] },
      { name: "Entry hall", usage: "hall", rect: [5.5, 5.2, 1.6, 4.5] },
      { name: "Kitchen", usage: "kitchen", rect: [7.1, 5.2, 4, 4.5] },
      { name: "Bedroom 4", usage: "bedroom", rect: [11.1, 5.2, 3.9, 4.5] },
    ],
    entry: "Entry hall",
    doors: [
      ["Entry hall", "Living room"], ["Entry hall", "Kitchen"], ["Entry hall", "Corridor"], ["Corridor", "Bedroom 1"], ["Corridor", "Bedroom 2"],
      ["Corridor", "Bathroom 1"], ["Corridor", "Bedroom 3"], ["Corridor", "Bathroom 2"], ["Corridor", "Bedroom 4"],
    ],
  },
  {
    key: "D",
    title: "L-shaped, two bedrooms, 11 by 12",
    rooms: [
      { name: "Living room", usage: "living", rect: [0, 7.5, 5.5, 4.5] },
      { name: "Kitchen", usage: "kitchen", rect: [5.5, 7.5, 4, 4.5] },
      { name: "Hall", usage: "hall", rect: [9.5, 0, 1.5, 12] },
      { name: "Bedroom 1", usage: "bedroom", rect: [5.5, 4.75, 4, 2.75] },
      { name: "Bedroom 2", usage: "bedroom", rect: [5.5, 2, 4, 2.75] },
      { name: "Bathroom", usage: "bathroom", rect: [5.5, 0, 4, 2] },
    ],
    entry: "Hall",
    doors: [["Hall", "Kitchen"], ["Kitchen", "Living room"], ["Hall", "Bedroom 1"], ["Hall", "Bedroom 2"], ["Hall", "Bathroom"]],
  },
  {
    key: "E",
    title: "Two storeys, 9 by 7.5",
    rooms: [
      { name: "Living room", usage: "living", rect: [0, 3, 5, 4.5] },
      { name: "Kitchen", usage: "kitchen", rect: [5, 3, 4, 4.5] },
      { name: "Hall", usage: "hall", rect: [0, 0, 6.5, 3] },
      { name: "Bathroom", usage: "bathroom", rect: [6.5, 0, 2.5, 3] },
      { name: "Bedroom 1", usage: "bedroom", rect: [0, 3, 3, 4.5], storey: 2 },
      { name: "Bedroom 2", usage: "bedroom", rect: [3, 3, 2.6, 4.5], storey: 2 },
      { name: "Bedroom 3", usage: "bedroom", rect: [5.6, 3, 3.4, 4.5], storey: 2 },
      { name: "Landing", usage: "hall", rect: [0, 0, 7, 3], storey: 2 },
      { name: "Bathroom up", usage: "bathroom", rect: [7, 0, 2, 3], storey: 2 },
    ],
    entry: "Living room",
    doors: [["Living room", "Hall"], ["Hall", "Kitchen"], ["Hall", "Bathroom"], ["Landing", "Bedroom 1"], ["Landing", "Bedroom 2"], ["Landing", "Bedroom 3"], ["Landing", "Bathroom up"]],
    stair: { x: 1.2, z: 1.5, rotation: 90 },
  },
];

const room = (r: PlanRoom) => `${r.name}${r.usage === "hall" && !/hall/i.test(r.name) ? " (hall)" : ""}: ${r.rect.join(", ")}.`;

/** One plan as the model reads it. */
export function planText(plan: Plan): string {
  const ground = plan.rooms.filter((r) => !r.storey);
  const upper = plan.rooms.filter((r) => r.storey);
  const doors = plan.doors.map(([a, b]) => `${a}-${b}`).join(", ");
  const lines = [`${plan.key}. ${plan.title}. ${ground.map(room).join(" ")} Entry outdoors-${plan.entry} on the front.`];
  if (upper.length === 0) lines.push(`Doors ${doors}.`);
  else {
    const s = plan.stair!;
    lines.push(
      `Then add_level, and on it: ${upper.map(room).join(" ")} Doors ${doors}; windows upstairs too.`,
      `add_stair from the ground floor at position {x: ${s.x}, z: ${s.z}} with rotation ${s.rotation}: it climbs along +X inside the Hall onto the Landing. set_roof last.`,
    );
  }
  return lines.join(" ");
}
