import { Mermaid } from "../Mermaid";

const RUNTIME = `flowchart TB
  subgraph Browser["Browser: the app"]
    UI["Right panel<br/>Objects tab, Agent tab"]
    Loop["Agent turn loop"]
    Actions["Action registry<br/>schema, validation, run"]
    State[("House state<br/>TypeScript, undo")]
    Store[("localStorage<br/>per account")]
    Design["Design view<br/>Three.js"]
    UI --> Actions
    Loop -- "each tool call" --> Actions
    Actions --> State
    State --> Store
    State --> Design
  end
  subgraph AWS["IncuLab AWS account"]
    DNS["Route 53<br/>housecrafter.xyz"]
    subgraph Host["Shared EC2 host"]
      Nginx["Nginx<br/>TLS, static site, reverse proxy"]
      API["Node TypeScript API<br/>Fastify: /healthz, /api/me, /api/agent"]
    end
  end
  LE["Let's Encrypt<br/>certbot, DNS-01"]
  Model["OpenAI<br/>key on the server"]
  Clerk["Clerk<br/>sign-up, sign-in"]
  Browser -. "name lookup" .-> DNS
  Browser == "HTTPS" ==> Nginx
  Nginx == "/api" ==> API
  Loop -- "conversation only" --> API
  API -- "text, tool calls" --> Loop
  API --> Model
  UI -- "sign-up, sign-in" --> Clerk
  API -- "verify session token" --> Clerk
  Host -- "certificate" --> LE`;

const DEPLOY = `flowchart LR
  subgraph Infra["When the infrastructure changes"]
    CDK["CDK: shared-host stack<br/>A records, _acme-challenge rights"] --> Ansible["Ansible playbook<br/>Nginx site, certificate"]
  end
  subgraph Release["Every release: deploy-site"]
    Build["Build web/"] --> S3["Tarball to S3"] --> SSM["Install on the host<br/>through SSM"] --> Switch["Switch current"] --> Check["Check the URL"]
  end
  Check -. "if needed" .-> Rollback["deploy-site rollback<br/>previous release"]`;

export function Architecture() {
  return (
    <>
      <p>
        Housecrafter is three pieces: a browser app that holds the house, a small Node API that verifies sessions and talks to
        the model, and one shared EC2 host that serves both over HTTPS. This article says what runs where and how it is
        deployed.
      </p>

      <h2>What runs where</h2>
      <Mermaid source={RUNTIME} caption="Runtime architecture. Thick lines: the request path; dotted: DNS." />
      <h3>The browser holds the house</h3>
      <p>
        The authoritative house state is TypeScript in the browser (<code>packages/domain</code>), saved to{" "}
        <code>localStorage</code> per account after every edit. The design view draws it with Three.js, with textures served
        as static files. There is no project database: the server stores no house, so there is nothing to migrate, back up or
        leak on that side.
      </p>
      <h3>A small Node API</h3>
      <p>
        <code>api/</code> is one Fastify process in TypeScript, Node 20 or later. It has three routes:
      </p>
      <ul>
        <li><code>GET /healthz</code> → <code>{'{"ok": true}'}</code>, open, for the deploy check.</li>
        <li><code>GET /api/me</code> → the Clerk user id of the session.</li>
        <li><code>POST /api/agent</code> → one model round for the Agent tab, with the model key added on the server.</li>
      </ul>
      <p>
        Every <code>/api/*</code> route verifies the Clerk session token with <code>@clerk/backend</code>, from the instance's
        PEM public key (<code>CLERK_JWT_KEY</code>) or its secret key (<code>CLERK_SECRET_KEY</code>), and refuses to start with
        neither. CORS and the token's authorised party are limited to <code>ALLOWED_ORIGINS</code>. It listens on{" "}
        <code>127.0.0.1</code> by default, behind Nginx. The rate limit is in memory, which is enough because one process
        serves the API.
      </p>
      <h3>Why Node and TypeScript</h3>
      <p>
        One language from the domain model to the server: the agent's tools are exported from the same action registry the
        browser runs, and the API checks requests against a copy of <code>packages/agent</code>'s wire format.
      </p>

      <h2>The host</h2>
      <p>
        Housecrafter is being deployed to <code>https://housecrafter.xyz</code> as one more site on the existing IncuLab
        shared host, not a dedicated instance:
      </p>
      <ul>
        <li>One small EC2 instance with an Elastic IP; its security group opens ports 80 and 443 only. No SSH and no key pair: access is through AWS Systems Manager.</li>
        <li>Nginx terminates TLS, redirects HTTP to HTTPS, serves the static site and proxies the API to <code>127.0.0.1</code>.</li>
        <li>Certificates come from Let's Encrypt through certbot with the DNS-01 challenge on Route 53, renewed by a timer that reloads Nginx afterwards.</li>
        <li>Each API runs as a supervisor program, restarted automatically, with rotated logs.</li>
      </ul>
      <p>
        The web app routes in the browser, so every client route, <code>/blog/…</code> included, has to fall back to{" "}
        <code>index.html</code> on the host.
      </p>

      <h2>Two tools, two jobs</h2>
      <Mermaid source={DEPLOY} caption="Infrastructure changes go through CDK and Ansible; releases go through deploy-site alone." />
      <p>
        <strong>CDK provisions infrastructure</strong>, and runs only when the infrastructure changes. Housecrafter adds its
        Route 53 A records and certbot's <code>_acme-challenge</code> rights for <code>housecrafter.xyz</code> to the existing{" "}
        <code>shared-host</code> stack: no new stack, no new instance, nothing recreated. The host's Ansible playbook then
        creates the Nginx site and the certificate, once per new name.
      </p>
      <p>
        <strong>A release script ships each version.</strong> <code>deploy-site</code> builds <code>web/</code>, uploads a
        tarball to S3, installs it on the instance through SSM, switches the <code>current</code> release and checks the URL;{" "}
        <code>deploy-site rollback</code> returns to the previous release. A new version never needs CDK or Ansible.
      </p>

      <h2>In progress</h2>
      <p>
        <code>deploy-site</code> ships the static web app. The API's deployment is in progress: it needs its own supervisor
        program and a Node release script, the equivalent of the host's existing <code>deploy-api</code>, which installs a
        Python virtual environment and so cannot ship a Node service.
      </p>
    </>
  );
}
