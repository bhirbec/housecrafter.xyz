import type { ComponentType } from "react";
import { Link, Route, Routes, useParams } from "react-router-dom";
import { AgentTurnFlow } from "./articles/AgentTurnFlow";
import { Architecture } from "./articles/Architecture";
import { TechnicalPrd } from "./articles/TechnicalPrd";
import "./blog.css";

export interface Post {
  slug: string;
  title: string;
  summary: string;
  Body: ComponentType;
}

export const POSTS: Post[] = [
  {
    slug: "technical-prd",
    title: "Technical PRD",
    summary: "What Housecrafter is, the house model, the one set of actions behind the panel and the agent, and what is not done yet.",
    Body: TechnicalPrd,
  },
  {
    slug: "agent-turn-flow",
    title: "Agent turn flow",
    summary: "How one request in the Agent tab becomes edits: the loop runs in the browser, the API only talks to the model.",
    Body: AgentTurnFlow,
  },
  {
    slug: "architecture",
    title: "Architecture (Node, EC2)",
    summary: "A browser app, a small Node API and one shared EC2 host: what runs where, and how infrastructure and releases are kept apart.",
    Body: Architecture,
  },
];

/** `/blog` and `/blog/:slug`, mounted under `/blog/*`. */
export function BlogRoutes() {
  return (
    <Routes>
      <Route index element={<BlogIndex />} />
      <Route path=":slug" element={<BlogArticle />} />
    </Routes>
  );
}

function BlogIndex() {
  return (
    <section className="blog">
      <h1>Technical blog</h1>
      <p className="blog-lede">How Housecrafter is built, written from the code in its public repository.</p>
      <ul className="blog-list">
        {POSTS.map((post) => (
          <li key={post.slug}>
            <h2><Link to={`/blog/${post.slug}`}>{post.title}</Link></h2>
            <p>{post.summary}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function BlogArticle() {
  const { slug } = useParams();
  const post = POSTS.find((p) => p.slug === slug);
  if (!post) {
    return (
      <section className="blog">
        <h1>Article not found</h1>
        <p>There is no article at this address. <Link to="/blog">See all articles</Link>.</p>
      </section>
    );
  }
  return (
    <article className="blog blog-article">
      <p className="blog-back"><Link to="/blog">← All articles</Link></p>
      <h1>{post.title}</h1>
      <post.Body />
      <p className="blog-back"><Link to="/blog">← All articles</Link></p>
    </article>
  );
}
