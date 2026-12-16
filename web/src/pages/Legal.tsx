import { Link } from "react-router-dom";

const CONTACT = "dev@squad33.ai";

export function Privacy() {
  return (
    <article className="prose">
      <h1>Privacy</h1>
      <p>Housecrafter keeps as little about you as it can. This page says what that is.</p>
      <h2>Your account</h2>
      <p>
        Sign-in is handled by <a href="https://clerk.com">Clerk</a>. You sign up with an email address and a password,
        and Clerk stores your account. Housecrafter uses your Clerk user id to keep your house apart from other accounts'.
        There is no social sign-in. <a href="https://clerk.com/legal/privacy">Clerk's privacy policy</a> covers what it
        keeps.
      </p>
      <h2>Your house</h2>
      <p>
        The house you design is saved in your browser's <code>localStorage</code>, under your account, after every edit.
        It is not sent to a server: it stays on the device and browser you used, and clearing your browser's site data
        deletes it. Another account signed in on the same browser has its own house.
      </p>
      <h2>Textures</h2>
      <p>
        The materials come from <a href="https://ambientcg.com">ambientCG</a> under CC0 and are served from this site;
        see <Link to="/credits">Credits</Link>.
      </p>
      <h2>Contact</h2>
      <p>
        Questions or a request to delete your account: <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.
      </p>
    </article>
  );
}

export function Terms() {
  return (
    <article className="prose">
      <h1>Terms</h1>
      <p>Housecrafter is an early, free tool for sketching a house in 3D. By using it you accept these plain terms.</p>
      <ul>
        <li>It is provided as is. It is not an architectural, engineering or building-code tool; check any real plan with a professional.</li>
        <li>Your house lives in your browser (see <Link to="/privacy">Privacy</Link>), so keep in mind it can be lost if you clear site data or switch browsers.</li>
        <li>What you design is yours.</li>
        <li>The textures are CC0 from ambientCG (see <Link to="/credits">Credits</Link>).</li>
        <li>Do not abuse the service or try to break into other accounts. We may close an account that does.</li>
        <li>The app and these terms may change as Housecrafter grows.</li>
      </ul>
      <p>
        Contact: <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.
      </p>
    </article>
  );
}
