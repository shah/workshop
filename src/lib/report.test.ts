import { expect, test } from "bun:test";
import { doctorHtml, escapeHtml } from "./report";

test("text is escaped so a finding cannot inject markup", () => {
  expect(escapeHtml(`<script>"x"&'y'</script>`)).toBe(
    "&lt;script&gt;&quot;x&quot;&amp;&#39;y&#39;&lt;/script&gt;",
  );
  const html = doctorHtml({
    system: "Test <OS>",
    version: "1.0",
    checks: [{ check: "<b>x</b>", status: "warn", detail: "a & b" }],
    advice: ["sudo apt install <pkg>"],
    next: [{ title: "Do <it>", command: "workshop fix" }],
  });
  expect(html).not.toContain("<b>x</b>");
  expect(html).toContain("&lt;b&gt;x&lt;/b&gt;");
  expect(html).toContain("a &amp; b");
  expect(html).toContain('data-copy="workshop fix"');
});

test("the page is self-contained", () => {
  const html = doctorHtml({
    system: "s",
    version: "v",
    checks: [],
    advice: [],
    next: [],
  });
  expect(html).not.toMatch(/https?:\/\//);
  expect(html).toContain("everything looks fine");
});
