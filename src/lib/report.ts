/** The doctor report as one self-contained HTML page: no network, no external files. */

export type ReportCheck = {
  check: string;
  status: "ok" | "warn" | "missing";
  detail: string;
};
export type ReportData = {
  system: string;
  checks: readonly ReportCheck[];
  advice: readonly string[];
  next: readonly { title: string; command: string }[];
  version: string;
};

export function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

const label: Record<ReportCheck["status"], string> = {
  ok: "OK",
  warn: "Look at this",
  missing: "Missing",
};

function copyable(command: string): string {
  const safe = escapeHtml(command);
  return `<div class="cmd"><code>${safe}</code><button type="button" data-copy="${safe}">Copy</button></div>`;
}

export function doctorHtml(data: ReportData): string {
  const rows = data.checks
    .map(
      (c) =>
        `<tr class="${c.status}"><td><span class="tag">${label[c.status]}</span></td><td>${escapeHtml(c.check)}</td><td>${escapeHtml(c.detail)}</td></tr>`,
    )
    .join("\n");
  const todo = data.checks.filter((c) => c.status !== "ok").length;
  const next = data.next.length
    ? `<h2>What to do next</h2>${data.next
        .map((n) => `<p>${escapeHtml(n.title)}</p>${copyable(n.command)}`)
        .join("\n")}`
    : "";
  const advice = data.advice.length
    ? `<h2>To install on ${escapeHtml(data.system)}</h2>${data.advice.map(copyable).join("\n")}`
    : "";
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Workshop check</title>
<style>
:root{color-scheme:light dark;--bg:#fff;--fg:#1d1d1f;--mut:#6b6b70;--line:#d9d9de;--ok:#1a7f37;--warn:#9a6700;--bad:#c62828;--chip:#f3f3f5}
@media (prefers-color-scheme:dark){:root{--bg:#161618;--fg:#f2f2f4;--mut:#9a9aa2;--line:#34343a;--ok:#4cc26a;--warn:#e3b341;--bad:#ff7b72;--chip:#232327}}
body{font:16px/1.5 system-ui,sans-serif;background:var(--bg);color:var(--fg);margin:0;padding:24px 16px}
main{max-width:860px;margin:0 auto}
h1{font-size:1.5rem;margin:0 0 4px}h2{font-size:1.1rem;margin:28px 0 8px}
.sub{color:var(--mut);margin:0 0 20px}
table{width:100%;border-collapse:collapse}td{padding:8px 10px;border-top:1px solid var(--line);vertical-align:top}
.tag{display:inline-block;white-space:nowrap;padding:1px 8px;border-radius:99px;background:var(--chip);font-size:.8rem;font-weight:600}
.ok .tag{color:var(--ok)}.warn .tag{color:var(--warn)}.missing .tag{color:var(--bad)}
.cmd{display:flex;gap:8px;align-items:center;background:var(--chip);border-radius:8px;padding:8px 10px;margin:6px 0}
.cmd code{flex:1;overflow-wrap:anywhere;white-space:pre-wrap;font:.9rem ui-monospace,Consolas,monospace}
button{font:inherit;padding:4px 12px;border-radius:6px;border:1px solid var(--line);background:var(--bg);color:var(--fg);cursor:pointer}
</style></head><body><main>
<h1>Workshop check</h1>
<p class="sub">${escapeHtml(data.system)} · workshop ${escapeHtml(data.version)} · ${todo ? `${todo} thing(s) to look at` : "everything looks fine"}</p>
<table>${rows}</table>
${next}
${advice}
</main>
<script>
document.querySelectorAll("button[data-copy]").forEach(function(b){b.addEventListener("click",function(){
var t=b.getAttribute("data-copy");
var done=function(){b.textContent="Copied";setTimeout(function(){b.textContent="Copy"},1500)};
if(navigator.clipboard){navigator.clipboard.writeText(t).then(done)}else{var a=document.createElement("textarea");a.value=t;document.body.appendChild(a);a.select();document.execCommand("copy");a.remove();done()}
})});
</script></body></html>
`;
}
