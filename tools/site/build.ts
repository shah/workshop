#!/usr/bin/env -S bun --no-env-file
/**
 * Builds the documentation site into site-dist/ from the typed model.
 *
 *   bun tools/site/build.ts          build
 *   bun tools/site/build.ts --check  build into a temp folder and check links; write nothing else
 *
 * The pages are `Doc` values (model/site, model/docs). Code is highlighted at
 * build time with Shiki, so the pages need no script to be readable. Diagrams
 * are Mermaid, drawn in the browser. Dependencies live in tools/site/package.json.
 */
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Marked } from "marked";
import { createHighlighter, type Highlighter } from "shiki";
import {
  assertNever,
  type Block,
  type Doc,
} from "../../packages/docgen/doc.ts";
import { home, pages, sections } from "../../model/site/index.ts";

const here = import.meta.dir;
const repoRoot = resolve(here, "../..");
const repoUrl = "https://github.com/shah/workshop";
const base = process.env["SITE_BASE"] ?? "/workshop/";

const escapeHtml = (s: string): string =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** Links in the model point at repository files; on the site they open on GitHub. */
function rewriteHref(href: string): string {
  if (/^([a-z][a-z0-9+.-]*:|#|\/)/i.test(href)) return href;
  const sitePage = /^\.\.\/([a-z-]+)\/?(#.*)?$/.exec(href);
  if (sitePage) return `${base}${sitePage[1]}/${sitePage[2] ?? ""}`;
  const clean = href.replace(/^(\.\.?\/)+/, "");
  const kind = clean.endsWith("/") ? "tree" : "blob";
  return `${repoUrl}/${kind}/main/${clean}`;
}

const marked = new Marked({ gfm: true });
marked.use({
  renderer: {
    link({ href, title, tokens }) {
      const target = rewriteHref(href);
      const external = /^https?:/i.test(target) && !target.startsWith(base);
      const attrs = external ? ' rel="noopener"' : "";
      const t = title ? ` title="${escapeHtml(title)}"` : "";
      return `<a href="${escapeHtml(target)}"${t}${attrs}>${this.parser.parseInline(tokens)}</a>`;
    },
  },
});
const inline = (text: string): string => {
  const html = marked.parseInline(text, { async: false });
  return typeof html === "string" ? html : "";
};
const plain = (text: string): string =>
  text.replace(/[`*_]/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");

const slugify = (text: string): string =>
  plain(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "section";

let highlighter: Highlighter;
const languages = [
  "sh",
  "bash",
  "powershell",
  "typescript",
  "json",
  "jsonc",
  "toml",
  "yaml",
  "fish",
  "ini",
  "text",
];

function codeHtml(lang: string, text: string): string {
  if (lang === "mermaid")
    return `<div class="diagram"><pre class="mermaid">${escapeHtml(text)}</pre></div>`;
  const known = languages.includes(lang)
    ? lang
    : lang === "ts"
      ? "typescript"
      : "text";
  const body = highlighter.codeToHtml(text, {
    lang: known,
    themes: { light: "github-light", dark: "github-dark" },
    defaultColor: false,
  });
  const label =
    lang && lang !== "text"
      ? `<span class="lang">${escapeHtml(lang)}</span>`
      : "";
  const one = text.includes("\n") ? "" : " oneline";
  return `<div class="code${one}">${label}<button class="copy" type="button" aria-label="Copy code">Copy</button>${body}</div>`;
}

interface Heading {
  level: number;
  id: string;
  text: string;
}

function renderDoc(doc: Doc, headings: Heading[], used: Set<string>): string {
  const out: string[] = [];
  const render = (block: Block): string => {
    switch (block.kind) {
      case "heading": {
        let id = slugify(block.text);
        for (let n = 2; used.has(id); n++) id = `${slugify(block.text)}-${n}`;
        used.add(id);
        if (block.level === 2 || block.level === 3)
          headings.push({ level: block.level, id, text: plain(block.text) });
        return `<h${block.level} id="${id}">${inline(block.text)}<a class="anchor" href="#${id}" aria-label="Link to this section">#</a></h${block.level}>`;
      }
      case "paragraph":
        return `<p>${inline(block.text)}</p>`;
      case "quote": {
        const warn = /^\*\*(Careful|Warning|Note)/.test(block.text)
          ? ' class="warn"'
          : "";
        return `<blockquote${warn}><p>${inline(block.text.replace(/\n/g, " "))}</p></blockquote>`;
      }
      case "code":
        return codeHtml(block.lang, block.text);
      case "list": {
        const tag = block.ordered ? "ol" : "ul";
        const items = block.items
          .map(
            (i) =>
              `<li>${inline(i.text)}${i.children.map(render).join("")}</li>`,
          )
          .join("");
        return `<${tag}>${items}</${tag}>`;
      }
      case "table":
        return `<div class="table-wrap"><table><thead><tr>${block.head.map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${block.rows
          .map(
            (r) =>
              `<tr>${block.head.map((_, i) => `<td>${inline(r[i] ?? "")}</td>`).join("")}</tr>`,
          )
          .join("")}</tbody></table></div>`;
      case "requirement":
        return `<div class="req"><span class="id">${block.id}</span><span>${inline(block.text)}</span></div>`;
      default:
        return assertNever(block);
    }
  };
  for (const block of doc) out.push(render(block));
  return out.join("\n");
}

const icons: Record<string, string> = {
  terminal: '<path d="M4 17l6-5-6-5M12 19h8"/>',
  shield:
    '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  branch:
    '<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="8" r="2"/><path d="M6 7v10M18 10c0 4-6 3-12 7"/>',
  bot: '<rect x="4" y="8" width="16" height="11" rx="3"/><path d="M12 4v4M9 13h.01M15 13h.01M9 16.5h6"/>',
  refresh:
    '<path d="M20 11a8 8 0 0 0-14-4M4 4v4h4M4 13a8 8 0 0 0 14 4M20 20v-4h-4"/>',
};
const icon = (name: string): string =>
  `<span class="icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] ?? ""}</svg></span>`;

const logo = `<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#c2410c"/><path d="M9 11l5 5-5 5M17 22h6" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

function shell(options: {
  title: string;
  description: string;
  path: string;
  body: string;
  headings?: Heading[];
  withSide: boolean;
  current?: string;
}): string {
  const {
    title,
    description,
    path,
    body,
    headings = [],
    withSide,
    current,
  } = options;
  const fullTitle = path === "" ? title : `${title} · Workshop`;
  const side = sections
    .map((section) => {
      const items = pages.filter((p) => p.section === section);
      if (!items.length) return "";
      return `<h4>${section}</h4>${items
        .map(
          (p) =>
            `<a href="${base}${p.slug}/"${p.slug === current ? ' aria-current="page"' : ""}>${escapeHtml(p.title)}</a>`,
        )
        .join("")}`;
    })
    .join("");
  const toc = headings.length
    ? `<aside class="toc" aria-label="On this page"><h4>On this page</h4>${headings
        .map(
          (h) =>
            `<a class="l${h.level}" href="#${h.id}">${escapeHtml(h.text)}</a>`,
        )
        .join("")}</aside>`
    : '<aside class="toc"></aside>';
  const ordered = pages;
  const index = ordered.findIndex((p) => p.slug === current);
  const prev = index > 0 ? ordered[index - 1] : undefined;
  const next = index >= 0 ? ordered[index + 1] : undefined;
  const pager = withSide
    ? `<div class="pager">${prev ? `<a href="${base}${prev.slug}/"><small>Previous</small>${escapeHtml(prev.title)}</a>` : "<span></span>"}${next ? `<a href="${base}${next.slug}/"><small>Next</small>${escapeHtml(next.title)}</a>` : "<span></span>"}</div>`
    : "";
  const layout = withSide
    ? `<div class="shell"><nav class="side" aria-label="Documentation">${side}</nav><main class="prose" id="main">${body}${pager}</main>${toc}</div>`
    : `<main id="main">${body}</main>`;
  return `<!doctype html>
<html lang="en" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(fullTitle)}</title>
<meta name="description" content="${escapeHtml(description)}">
<meta property="og:title" content="${escapeHtml(fullTitle)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta name="color-scheme" content="light dark">
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(logo.replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" '))}">
<script>try{var t=localStorage.getItem("theme")||(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");document.documentElement.dataset.theme=t}catch(e){}</script>
<link rel="stylesheet" href="${base}site.css">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="top"><div class="top-inner">
<a class="brand" href="${base}">${logo}Workshop</a>
<nav aria-label="Site">
<a class="wide" href="${base}getting-started/">Get started</a>
<a class="wide" href="${base}recipes/">Recipes</a>
<a class="wide" href="${base}reference/">Reference</a>
<a href="${repoUrl}" rel="noopener">GitHub</a>
<button type="button" data-theme-toggle aria-label="Switch between light and dark"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 3v18" /><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/></svg></button>
<button type="button" class="menu-button" data-menu aria-label="Menu"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
</nav></div></header>
${layout}
<footer class="footer">Workshop is open source under the terms in the <a href="${repoUrl}">repository</a>. These pages are generated from its typed model, so they match the code.</footer>
<script src="${base}site.js" type="module"></script>
</body>
</html>
`;
}

function homeHtml(): string {
  const install = [
    {
      id: "unix",
      os: "unix",
      label: "Linux · macOS · WSL",
      lang: "sh",
      text: "curl -fsSL https://raw.githubusercontent.com/shah/workshop/main/install/bootstrap.sh | sh",
    },
    {
      id: "windows",
      os: "windows",
      label: "Windows 11",
      lang: "powershell",
      text: "irm https://raw.githubusercontent.com/shah/workshop/main/install/bootstrap.ps1 | iex",
    },
  ];
  const tabs = `<div class="tabs"><div role="tablist" aria-label="Operating system">${install
    .map(
      (i) =>
        `<button role="tab" data-os="${i.os}" aria-controls="p-${i.id}" aria-selected="false">${i.label}</button>`,
    )
    .join(
      "",
    )}</div>${install.map((i) => `<div role="tabpanel" id="p-${i.id}" hidden>${codeHtml(i.lang, i.text)}</div>`).join("")}</div>`;
  return `<section class="hero">
<span class="eyebrow">Open source · Linux, macOS, WSL, Windows 11</span>
<h1>${escapeHtml(home.title).replace("workshop", "<em>workshop</em>")}</h1>
<p class="lead">${inline(home.lead)}</p>
${tabs}
<div class="cta"><a class="btn primary" href="${base}getting-started/">Get started</a><a class="btn" href="${base}how-it-works/">How it works</a><a class="btn" href="${repoUrl}">View on GitHub</a></div>
<div class="os"><span>No sudo</span><span>Safe to re-run</span><span>Strict TypeScript</span><span>Built on mise</span></div>
</section>
<section class="section"><h2>What you get</h2><p class="sub">${inline(home.tagline)}</p>
<div class="grid">${home.features.map((f) => `<div class="card">${icon(f.icon)}<h3>${escapeHtml(f.title)}</h3><p>${inline(f.text)}</p></div>`).join("")}</div></section>
<section class="section"><h2>From nothing to a workshop in three steps</h2><p class="sub">The installer asks for nothing it can find out for itself.</p>
<div class="steps">${home.steps.map((s) => `<div class="step"><div><h3>${escapeHtml(s.title)}</h3><p>${inline(s.text)}</p></div></div>`).join("")}</div></section>
<section class="section"><h2>Pick your story</h2><p class="sub">Short recipes for the things people actually do.</p>
<div class="grid">${home.stories.map((s) => `<a class="card" href="${base}${s.slug}"><h3>${escapeHtml(s.title)}</h3><p>${inline(s.text)}</p></a>`).join("")}</div></section>`;
}

async function build(outDir: string): Promise<string[]> {
  highlighter = await createHighlighter({
    themes: ["github-light", "github-dark"],
    langs: languages.filter((l) => l !== "text" && l !== "sh"),
  });
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });
  const written: string[] = [];
  const put = async (rel: string, content: string) => {
    const path = join(outDir, rel);
    await mkdir(join(path, ".."), { recursive: true });
    await writeFile(path, content);
    written.push(rel);
  };
  await put(
    "index.html",
    shell({
      title: home.title,
      description: home.lead.replace(/[*`]/g, ""),
      path: "",
      body: homeHtml(),
      withSide: false,
    }),
  );
  for (const page of pages) {
    const headings: Heading[] = [];
    const body = renderDoc(page.doc, headings, new Set());
    // The first heading is the page title; a lead paragraph follows it.
    await put(
      `${page.slug}/index.html`,
      shell({
        title: page.title,
        description: page.summary,
        path: page.slug,
        body,
        headings,
        withSide: true,
        current: page.slug,
      }),
    );
  }
  await put(
    "404.html",
    shell({
      title: "Page not found",
      description: "This page does not exist.",
      path: "404",
      body: `<section class="hero"><h1>Not <em>found</em></h1><p class="lead">That page is not here. Try the <a href="${base}">home page</a> or the <a href="${base}reference/">reference</a>.</p></section>`,
      withSide: false,
    }),
  );
  await put(".nojekyll", "");
  await cp(join(here, "site.css"), join(outDir, "site.css"));
  await cp(join(here, "site.js"), join(outDir, "site.js"));
  // Diagrams are drawn by Mermaid, served from the site itself: no third-party host, works offline.
  const mermaid = join(here, "node_modules", "mermaid", "dist");
  await cp(
    join(mermaid, "mermaid.esm.min.mjs"),
    join(outDir, "vendor", "mermaid", "mermaid.esm.min.mjs"),
  );
  await cp(
    join(mermaid, "chunks", "mermaid.esm.min"),
    join(outDir, "vendor", "mermaid", "chunks", "mermaid.esm.min"),
    { recursive: true },
  );
  return written;
}

/** Every internal link and in-page anchor must resolve. */
function checkLinks(outDir: string, files: string[]): string[] {
  const problems: string[] = [];
  const ids = new Map<string, Set<string>>();
  const html = new Map<string, string>();
  for (const f of files.filter((f) => f.endsWith(".html"))) {
    const text = readFileSync(join(outDir, f), "utf8");
    html.set(f, text);
    ids.set(
      f,
      new Set([...text.matchAll(/ id="([^"]+)"/g)].map((m) => m[1] ?? "")),
    );
  }
  for (const [file, text] of html)
    for (const m of text.matchAll(/href="([^"]+)"/g)) {
      const href = m[1] ?? "";
      if (/^(https?:|mailto:|data:)/.test(href)) continue;
      const hashAt = href.indexOf("#");
      const path = hashAt < 0 ? href : href.slice(0, hashAt);
      const hash = hashAt < 0 ? undefined : href.slice(hashAt + 1);
      let target = file;
      if (path) {
        if (!path.startsWith(base)) {
          problems.push(`${file}: ${href}`);
          continue;
        }
        const rest = path.slice(base.length);
        if (/\.(css|js)$/.test(rest)) continue;
        target =
          rest === ""
            ? "index.html"
            : rest.endsWith("/")
              ? `${rest}index.html`
              : `${rest}/index.html`;
        if (!html.has(target)) {
          problems.push(`${file}: ${href} (no such page)`);
          continue;
        }
      }
      if (hash && !ids.get(target)?.has(hash))
        problems.push(`${file}: ${href} (no such section)`);
    }
  return problems;
}

if (import.meta.main) {
  const check = process.argv.includes("--check");
  const out = check
    ? join(process.env["TMPDIR"] ?? "/tmp", "workshop-site-check")
    : join(repoRoot, "site-dist");
  const files = await build(out);
  const problems = checkLinks(out, files);
  for (const p of problems) console.error(`FAIL ${p}`);
  if (problems.length) process.exit(1);
  console.log(
    `Built ${files.length} files into ${existsSync(out) ? out : "?"}; every internal link resolves.`,
  );
}
