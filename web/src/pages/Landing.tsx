import { Link } from "react-router-dom";

const FEATURES = [
  { title: "Draw it yourself", body: "Walls, rooms, doors, windows and roofs, placed and edited with exact numbers." },
  { title: "Or ask the agent", body: "Describe a change in plain words and watch it land in the 3D view, one undoable step at a time." },
  { title: "Real textures", body: "Photo-scanned CC0 materials from ambientCG, credited on the Credits page." },
  { title: "Walk through it", body: "Press Play, drop a character on the plan and walk the rooms in first person." },
];

export function Landing() {
  return (
    <div className="landing-page">
      <section className="landing">
        <h1>Design your house with an AI assistant, then walk through it</h1>
        <p className="landing-lede">A 3D house editor in the browser. Your plan is saved in your browser.</p>
        <div className="landing-actions">
          <Link to="/app" className="cta">Open the app</Link>
          <Link to="/blog" className="cta-secondary">Read how it is built</Link>
        </div>
      </section>
      <section className="features" aria-label="Features">
        {FEATURES.map((f) => (
          <article key={f.title} className="feature">
            <h2>{f.title}</h2>
            <p>{f.body}</p>
          </article>
        ))}
      </section>
    </div>
  );
}
