import { renderToString } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { BlogRoutes, POSTS } from "./Blog";

function render(path: string): string {
  return renderToString(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/blog/*" element={<BlogRoutes />} />
      </Routes>
    </MemoryRouter>,
  );
}

const unescape = (html: string) => html.replace(/&#x27;/g, "'").replace(/&amp;/g, "&");

describe("blog", () => {
  it("/blog lists the three articles with links to their slugs", () => {
    const html = unescape(render("/blog"));
    expect(POSTS.map((p) => p.slug)).toEqual(["technical-prd", "agent-turn-flow", "architecture"]);
    for (const post of POSTS) {
      expect(html).toContain(`href="/blog/${post.slug}"`);
      expect(html).toContain(`>${post.title}</a>`);
    }
    expect(html.match(/<li>/g)).toHaveLength(3);
  });

  it.each(POSTS)("/blog/$slug renders its title, a diagram and a link back", (post) => {
    const html = unescape(render(`/blog/${post.slug}`));
    expect(html).toContain(`<h1>${post.title}</h1>`);
    expect(html).toContain('href="/blog"');
    expect(html).toContain('class="diagram"');
  });

  it("an unknown slug says so", () => {
    expect(render("/blog/nope")).toContain("Article not found");
  });
});
