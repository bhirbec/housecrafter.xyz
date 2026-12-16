import { useEffect, useId, useState } from "react";

type MermaidApi = typeof import("mermaid").default;

let mermaid: Promise<MermaidApi> | undefined;

/** Mermaid is imported on the first diagram shown, so it is in no chunk but its own. */
function loadMermaid(): Promise<MermaidApi> {
  mermaid ??= import("mermaid").then(({ default: api }) => {
    api.initialize({ startOnLoad: false, securityLevel: "strict", theme: "neutral", fontFamily: "inherit" });
    return api;
  });
  return mermaid;
}

/** A Mermaid diagram drawn in the browser; its source is shown until the SVG is ready, or if drawing fails. */
export function Mermaid({ source, caption }: { source: string; caption: string }) {
  const id = `mermaid-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const [svg, setSvg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadMermaid()
      .then((api) => api.render(id, source))
      .then(({ svg }) => !cancelled && setSvg(svg))
      .catch(() => !cancelled && setSvg(null));
    return () => {
      cancelled = true;
    };
  }, [id, source]);

  return (
    <figure className="diagram">
      {svg ? (
        <div className="diagram-svg" role="img" aria-label={caption} dangerouslySetInnerHTML={{ __html: svg }} />
      ) : (
        <pre className="diagram-source">{source}</pre>
      )}
      <figcaption>{caption}</figcaption>
    </figure>
  );
}
