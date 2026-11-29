// Small, dependency-free helpers: theme, copy buttons, install tabs, contents highlight, diagrams.
const root = document.documentElement;
const store = {
  get() {
    try {
      return localStorage.getItem("theme");
    } catch {
      return null;
    }
  },
  set(v) {
    try {
      localStorage.setItem("theme", v);
    } catch {
      /* private mode */
    }
  },
};
const apply = (t) => {
  root.dataset.theme = t;
};
apply(
  store.get() ??
    (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"),
);

document.querySelector("[data-theme-toggle]")?.addEventListener("click", () => {
  const next = root.dataset.theme === "dark" ? "light" : "dark";
  apply(next);
  store.set(next);
  drawDiagrams();
});
document
  .querySelector("[data-menu]")
  ?.addEventListener("click", () =>
    document.body.classList.toggle("menu-open"),
  );

for (const button of document.querySelectorAll("button.copy")) {
  button.addEventListener("click", async () => {
    const text =
      button
        .closest(".code")
        ?.querySelector("pre")
        ?.innerText.replace(/\n$/, "") ?? "";
    try {
      await navigator.clipboard.writeText(text);
      button.textContent = "Copied";
    } catch {
      button.textContent = "Press Ctrl+C";
    }
    setTimeout(() => {
      button.textContent = "Copy";
    }, 1600);
  });
}

for (const tabs of document.querySelectorAll(".tabs")) {
  const list = [...tabs.querySelectorAll('[role="tab"]')];
  const select = (chosen) => {
    for (const tab of list) {
      const on = tab === chosen;
      tab.setAttribute("aria-selected", String(on));
      tabs
        .querySelector("#" + tab.getAttribute("aria-controls"))
        ?.toggleAttribute("hidden", !on);
    }
  };
  for (const tab of list) tab.addEventListener("click", () => select(tab));
  // Start on the visitor's own system.
  const ua = navigator.userAgent;
  const mine = /Windows/.test(ua) ? "windows" : "unix";
  select(list.find((t) => t.dataset.os === mine) ?? list[0]);
}

const links = [...document.querySelectorAll(".toc a")];
if (links.length && "IntersectionObserver" in window) {
  const heads = links
    .map((a) => document.getElementById(a.getAttribute("href").slice(1)))
    .filter(Boolean);
  const seen = new Set();
  const observer = new IntersectionObserver(
    (entries) => {
      for (const e of entries)
        e.isIntersecting ? seen.add(e.target) : seen.delete(e.target);
      const first = heads.find((h) => seen.has(h));
      if (first)
        for (const a of links)
          a.classList.toggle(
            "active",
            a.getAttribute("href") === "#" + first.id,
          );
    },
    { rootMargin: "-70px 0px -70% 0px" },
  );
  for (const h of heads) observer.observe(h);
}

let mermaidModule;
async function drawDiagrams() {
  const blocks = [...document.querySelectorAll("pre.mermaid")];
  if (!blocks.length) return;
  mermaidModule ??= (
    await import(
      new URL("vendor/mermaid/mermaid.esm.min.mjs", import.meta.url).href
    )
  ).default;
  const dark = root.dataset.theme === "dark";
  mermaidModule.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    theme: "base",
    fontFamily: getComputedStyle(document.body).fontFamily,
    themeVariables: dark
      ? {
          background: "#1d2026",
          primaryColor: "#3a2415",
          primaryTextColor: "#e9e6df",
          primaryBorderColor: "#f08a4b",
          lineColor: "#a8b0ba",
          secondaryColor: "#14332f",
          tertiaryColor: "#1b1e24",
          clusterBkg: "#1b1e24",
          clusterBorder: "#2c3038",
          edgeLabelBackground: "#1d2026",
        }
      : {
          background: "#ffffff",
          primaryColor: "#fdeadd",
          primaryTextColor: "#1d2127",
          primaryBorderColor: "#c2410c",
          lineColor: "#4b5460",
          secondaryColor: "#dff3ef",
          tertiaryColor: "#f3f0e8",
          clusterBkg: "#f3f0e8",
          clusterBorder: "#e4dfd2",
          edgeLabelBackground: "#ffffff",
        },
  });
  for (const block of blocks) {
    block.dataset.source ??= block.textContent;
    block.removeAttribute("data-processed");
    block.textContent = block.dataset.source;
  }
  await mermaidModule.run({ nodes: blocks });
}
drawDiagrams();
