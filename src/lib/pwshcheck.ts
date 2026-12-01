/** Pure helpers for the daily "a newer PowerShell exists" check. */

/** The numeric parts of `7.5.4`, `v7.6.0-preview.1` or `7.5`; undefined when there are none. */
export function parseVersion(text: string): number[] | undefined {
  const m = /^v?(\d+(?:\.\d+){0,3})/.exec(text.trim());
  return m?.[1]?.split(".").map(Number);
}

/** True when `latest` is a stable version newer than `installed`. Prereleases never count. */
export function isNewer(latest: string, installed: string): boolean {
  if (/-/.test(latest.trim())) return false;
  const a = parseVersion(latest);
  const b = parseVersion(installed);
  if (!a || !b) return false;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x > y;
  }
  return false;
}

/** How to upgrade PowerShell on this platform. */
export function pwshUpgradeCommand(
  platform: "windows" | "macos" | "linux" | "wsl",
): string {
  switch (platform) {
    case "windows":
      return "winget upgrade --id Microsoft.PowerShell";
    case "macos":
      return "brew upgrade powershell";
    case "linux":
    case "wsl":
      return "update the powershell package with your package manager (https://aka.ms/powershell)";
  }
}

/** The one-line notice, or undefined when PowerShell is current or unknown. */
export function pwshNotice(
  installed: string | undefined,
  latest: string | undefined,
  platform: "windows" | "macos" | "linux" | "wsl",
): string | undefined {
  if (!installed || !latest || !isNewer(latest, installed)) return undefined;
  return `⬆️  PowerShell ${latest.replace(/^v/, "")} is available (you have ${installed}). Run: ${pwshUpgradeCommand(platform)}`;
}

/** Text shown when a shell is Windows PowerShell 5.1, which workshop does not support. */
export const windowsPowerShellRefusal =
  "workshop: Windows PowerShell 5.1 is not supported. Install PowerShell 7 with: winget install --id Microsoft.PowerShell, then open PowerShell 7 (pwsh) and set it as your default terminal profile.";
