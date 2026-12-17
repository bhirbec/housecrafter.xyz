import { lazy, Suspense, type ReactNode } from "react";
import { ClerkProvider, Show, SignIn, SignOutButton, SignUp, useAuth } from "@clerk/react";
import { Link, NavLink, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { clerkPublishableKey } from "./clerk";
import { Credits } from "./pages/Credits";
import { Landing } from "./pages/Landing";
import { Privacy, Terms } from "./pages/Legal";
import { ThemePicker } from "./ThemePicker";

const Workspace = lazy(() => import("./pages/Workspace").then((m) => ({ default: m.Workspace })));
const BlogRoutes = lazy(() => import("./blog/Blog").then((m) => ({ default: m.BlogRoutes })));

const blog = (
  <Suspense fallback={null}>
    <BlogRoutes />
  </Suspense>
);

export function App() {
  if (clerkPublishableKey === null) {
    return (
      <Shell auth={null}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/credits" element={<Credits />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="/terms" element={<Terms />} />
          <Route path="/blog/*" element={blog} />
          <Route path="/app" element={<NotConfigured />} />
          <Route path="/sign-in/*" element={<NotConfigured />} />
          <Route path="/sign-up/*" element={<NotConfigured />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Shell>
    );
  }
  return <ClerkApp publishableKey={clerkPublishableKey} />;
}

function ClerkApp({ publishableKey }: { publishableKey: string }) {
  const navigate = useNavigate();
  return (
    <ClerkProvider
      publishableKey={publishableKey}
      routerPush={(to) => navigate(to)}
      routerReplace={(to) => navigate(to, { replace: true })}
      signInUrl="/sign-in"
      signUpUrl="/sign-up"
      signInFallbackRedirectUrl="/app"
      signUpFallbackRedirectUrl="/app"
      afterSignOutUrl="/"
    >
      <SignedShell>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/credits" element={<Credits />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="/terms" element={<Terms />} />
          <Route path="/blog/*" element={blog} />
          <Route
            path="/app"
            element={
              <Show when="signed-in" fallback={<AuthCard><SignIn routing="hash" /></AuthCard>}>
                <Suspense fallback={null}>
                  <Workspace />
                </Suspense>
              </Show>
            }
          />
          <Route path="/sign-in/*" element={<AuthCard><SignIn routing="path" path="/sign-in" /></AuthCard>} />
          <Route path="/sign-up/*" element={<AuthCard><SignUp routing="path" path="/sign-up" /></AuthCard>} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </SignedShell>
    </ClerkProvider>
  );
}

/** The shell under Clerk: once signed in, `/app` is the editor alone, with its own floating bar. */
function SignedShell({ children }: { children: ReactNode }) {
  const { isSignedIn } = useAuth();
  const editor = useLocation().pathname === "/app" && isSignedIn === true;
  return (
    <Shell
      editor={editor}
      auth={
        <Show when="signed-in">
          <SignOutButton>
            <button className="link-button">Sign out</button>
          </SignOutButton>
        </Show>
      }
    >
      {children}
    </Shell>
  );
}

function Shell({ auth, editor = false, children }: { auth: ReactNode; editor?: boolean; children: ReactNode }) {
  return (
    <div className={editor ? "shell shell-editor" : "shell"}>
      {/* The editor's canvas takes the whole window, with no site header or footer: its own bar floats over it. */}
      {!editor && (
        <header className="header">
          <Link to="/" className="brand">Housecrafter</Link>
          <nav className="nav">
            <NavLink to="/" end>Home</NavLink>
            <NavLink to="/app">App</NavLink>
            <NavLink to="/blog">Blog</NavLink>
            <NavLink to="/credits">Credits</NavLink>
          </nav>
          <div className="header-auth">
            <ThemePicker />
            {auth}
          </div>
        </header>
      )}
      <main className="main">{children}</main>
      {!editor && (
        <footer className="footer">
          <nav className="footer-nav" aria-label="Footer">
            <Link to="/">Home</Link>
            <Link to="/app">App</Link>
            <Link to="/blog">Blog</Link>
            <Link to="/credits">Credits</Link>
            <Link to="/privacy">Privacy</Link>
            <Link to="/terms">Terms</Link>
          </nav>
          <a className="footer-contact" href="mailto:dev@squad33.ai">dev@squad33.ai</a>
        </footer>
      )}
    </div>
  );
}

function AuthCard({ children }: { children: ReactNode }) {
  return <div className="centered">{children}</div>;
}

function NotConfigured() {
  return (
    <div className="centered">
      <div className="notice" role="alert">
        <h1>Clerk is not configured</h1>
        <p>
          The app needs a Clerk sign-in. Set <code>VITE_CLERK_PUBLISHABLE_KEY</code> in{" "}
          <code>web/.env.local</code> and restart the dev server.
        </p>
      </div>
    </div>
  );
}

function NotFound() {
  return (
    <div className="centered">
      <div className="notice">
        <h1>Page not found</h1>
        <p>There is nothing at this address. It may have moved, or the link may be mistyped.</p>
        <p><Link to="/">Back home</Link> or <Link to="/app">open the app</Link>.</p>
      </div>
    </div>
  );
}
