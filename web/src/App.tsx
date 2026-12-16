import { lazy, Suspense, type ReactNode } from "react";
import { ClerkProvider, Show, SignIn, SignOutButton, SignUp } from "@clerk/react";
import { Link, NavLink, Route, Routes, useNavigate } from "react-router-dom";
import { clerkPublishableKey } from "./clerk";
import { Credits } from "./pages/Credits";
import { Landing } from "./pages/Landing";

const Workspace = lazy(() => import("./pages/Workspace").then((m) => ({ default: m.Workspace })));

export function App() {
  if (clerkPublishableKey === null) {
    return (
      <Shell auth={null}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/credits" element={<Credits />} />
          <Route path="*" element={<NotConfigured />} />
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
      <Shell
        auth={
          <Show when="signed-in">
            <SignOutButton>
              <button className="link-button">Sign out</button>
            </SignOutButton>
          </Show>
        }
      >
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/credits" element={<Credits />} />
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
      </Shell>
    </ClerkProvider>
  );
}

function Shell({ auth, children }: { auth: ReactNode; children: ReactNode }) {
  return (
    <div className="shell">
      <header className="header">
        <Link to="/" className="brand">Housecrafter</Link>
        <nav className="nav">
          <NavLink to="/" end>Home</NavLink>
          <NavLink to="/app">App</NavLink>
          <NavLink to="/credits">Credits</NavLink>
        </nav>
        <div className="header-auth">{auth}</div>
      </header>
      <main className="main">{children}</main>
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
        <p><Link to="/">Back home</Link></p>
      </div>
    </div>
  );
}
