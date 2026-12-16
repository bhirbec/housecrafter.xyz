import { Link } from "react-router-dom";
import { Mermaid } from "../Mermaid";

const SHARED_ACTIONS = `flowchart TD
  Manual["Objects tab<br/>forms, selection"] -- "action + input" --> Apply["store.apply(name, input)"]
  Agent["Agent tab"] -- "POST /api/agent" --> API["Node API<br/>session, rate limit, model key"]
  API -- "tool calls" --> Agent
  Agent -- "action + input" --> Apply
  Apply --> Validate{"Input schema +<br/>house invariants"}
  Validate -- "refused: code, message" --> Result["Result<br/>ok or error"]
  Validate -- "valid" --> Step["New state<br/>one undo step"]
  Step --> Save[("localStorage<br/>per account")]
  Step --> View["3D design view"]
  Step --> Result
  Result -- "shown" --> Manual
  Result -- "tool result" --> Agent`;

export function TechnicalPrd() {
  return (
    <>
      <p>
        Housecrafter is a 3D house editor in the browser. You lay out levels, walls and rooms, add doors, windows, a roof,
        stairs and kitchen or bathroom fixtures, and dress every surface in real textured materials. You can do it by hand in
        the right panel, or ask the agent in the same panel to do it for you. The last step of the plan is to walk through
        the house you designed, in first person, with collisions and doors that open.
      </p>
      <p>
        It was built as a full-stack TypeScript project within a hard two-hour timebox, with real accounts, a public
        repository and an HTTPS deployment. This article summarises the product requirements and how the code meets them
        today.
      </p>

      <h2>Who it is for</h2>
      <p>
        Someone imagining a house or a remodel: sketch quickly, ask “add a door between the kitchen and the living room”,
        then step inside to feel the volumes. The design and the walk use the same house and the same materials.
      </p>

      <h2>Routes</h2>
      <table>
        <thead>
          <tr><th>Route</th><th>What it shows</th><th>Access</th></tr>
        </thead>
        <tbody>
          <tr><td><code>/</code></td><td>The pitch, with links to the app and this blog</td><td>Public</td></tr>
          <tr><td><code>/app</code></td><td>The house editor</td><td>Clerk sign-in</td></tr>
          <tr><td><code>/blog</code>, <code>/blog/:slug</code></td><td>This technical blog</td><td>Public</td></tr>
          <tr><td><code>/credits</code></td><td>Every texture shipped, with source, author and licence</td><td>Public</td></tr>
          <tr><td><code>/privacy</code>, <code>/terms</code></td><td>What the app stores, and plain terms</td><td>Public</td></tr>
        </tbody>
      </table>

      <h2>Priorities</h2>
      <p>The work was ordered so that something coherent and usable exists as early as possible:</p>
      <ol>
        <li>A usable prototype: about ten object types and a rich set of real house textures.</li>
        <li>Real sign-up and sign-in with Clerk; no demo account, no mocked auth.</li>
        <li>An HTTPS deployment at <code>housecrafter.xyz</code>.</li>
        <li>Increments: the agent, walk mode, the garden, this blog.</li>
      </ol>
      <p>Furniture is out of scope.</p>

      <h2>The house model</h2>
      <p>
        <code>packages/domain</code> is pure TypeScript: no DOM, no Three.js, no network, no storage. Units are metres and
        degrees, Y is up and the floor plan lies on X/Z. Objects have stable ids such as <code>wall_1</code> and refer to each
        other by id, never by copy. The document is versioned (<code>schemaVersion: 1</code>).
      </p>
      <table>
        <thead>
          <tr><th>Object</th><th>Holds</th><th>Some of its rules</th></tr>
        </thead>
        <tbody>
          <tr><td>Level</td><td>name, elevation, height</td><td>At least one; no vertical overlap</td></tr>
          <tr><td>Wall</td><td>level, start and end points, thickness, height, a material per side</td><td>A wall between two rooms is one object, shared by both; thickness 0.05–0.6 m, height 2–4 m</td></tr>
          <tr><td>Room</td><td>level, name, usage, the walls of its loop, floor and ceiling materials</td><td>Its walls form one closed loop on its level</td></tr>
          <tr><td>Opening</td><td>a door or a window on one wall: offset, width, height, sill</td><td>Inside its wall, no overlap with another opening; door width 0.6–1.2 m</td></tr>
          <tr><td>Roof</td><td>flat or gable, pitch, overhang, material</td><td>Sits on the highest level that has walls; gable pitch 5–60°</td></tr>
          <tr><td>Stair</td><td>the two levels it joins, position, width, run</td><td>Joins two levels</td></tr>
          <tr><td>Fixture</td><td>countertop, sink, washbasin, shower or bathtub in a room</td><td>Size 0.2–3 m</td></tr>
        </tbody>
      </table>
      <p>
        Every invariant lives in one place, <code>validate.ts</code>. Adding a room as a rectangle reuses the walls already on
        its sides, splitting a longer collinear wall where it sticks out, so two adjacent rooms really share one wall.
      </p>

      <h2>One set of actions</h2>
      <p>
        The 26 actions (<code>add_room</code>, <code>update_wall</code>, <code>add_door</code>, <code>set_roof</code>,{" "}
        <code>apply_material</code>, <code>list_objects</code>, <code>validate_house</code>…) are each defined once as{" "}
        <code>{"{ name, description, input_schema, run(state, input) }"}</code>. The input schema is a JSON Schema, so the same
        definition serves as the agent's tool. <code>run</code> checks the input, builds a new state and accepts it only if
        validation finds no new problem:
      </p>
      <ul>
        <li>Success: <code>{"{ ok: true, state, changes: [{ text, ids }], select? }"}</code>.</li>
        <li>
          Refusal: <code>{"{ ok: false, error: { code, message, field? } }"}</code> with the house untouched. The codes are{" "}
          <code>invalid_input</code>, <code>not_found</code>, <code>out_of_range</code>, <code>conflict</code> and{" "}
          <code>unsupported</code>.
        </li>
      </ul>
      <p>
        The Objects tab and the Agent tab both go through the store's <code>apply</code>, so an edit made by the agent can be
        inspected and undone like one made by hand. A <code>History</code> gives undo and redo over immutable states.
      </p>
      <Mermaid source={SHARED_ACTIONS} caption="Two ways in, one set of actions, one house state." />

      <h2>Materials</h2>
      <p>
        No flat colours: <code>packages/textures</code> ships 42 house materials from{" "}
        <a href="https://ambientcg.com">ambientCG</a>, all CC0 1.0, each with 1K colour, normal and roughness maps (some with
        ambient occlusion), a real-world tile size and the surface slots it may go on: wall sides, floors, ceilings, roofs,
        door leaves, frames, stairs and fixtures. <code>apply_material</code> refuses a material on a slot it does not fit.
        New walls, rooms and roofs start with brick outside, plaster inside, oak floors and clay tiles, in the same undo step
        as the add. The <Link to="/credits">credits page</Link> lists every texture shipped.
      </p>

      <h2>Accounts and storage</h2>
      <p>
        <code>/app</code> requires a Clerk session. The house is the browser's: after every successful edit it is saved in{" "}
        <code>localStorage</code> under <code>housecrafter:house:&lt;Clerk user id&gt;</code>, so each account in a browser has its
        own house. No house data is stored on the server.
      </p>

      <h2>Not done yet</h2>
      <ul>
        <li>Walk mode in <code>/app</code>: a walk package on Marble3 exists (<code>packages/walk</code>); wiring it into the app is in progress.</li>
        <li>Redo in the interface (the domain history supports it) and server-side saving.</li>
        <li>Garden and outdoor ground textures; the terrain is a plain green plane.</li>
        <li>The deployment to <code>https://housecrafter.xyz</code>, described in the architecture article, is in progress.</li>
      </ul>
    </>
  );
}
