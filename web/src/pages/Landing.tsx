import { Link } from "react-router-dom";

export function Landing() {
  return (
    <section className="landing">
      <h1>Design your house with an AI assistant, then walk through it</h1>
      <Link to="/app" className="cta">Open the app</Link>
      <p>
        <Link to="/blog">Read how it is built</Link>
      </p>
    </section>
  );
}
