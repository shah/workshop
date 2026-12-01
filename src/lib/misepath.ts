import { isAbsolute, join } from "node:path";

type Env = Record<string, string | undefined>;

/**
 * Where mise keeps its data (its `shims` folder lives inside): `$XDG_DATA_HOME/mise` when
 * that is set to an absolute path; on Windows otherwise `%LOCALAPPDATA%\mise`, which is
 * mise's own default there; elsewhere `~/.local/share/mise`.
 */
export function miseDataDir(env: Env, home: string, windows: boolean): string {
  const xdgData = env["XDG_DATA_HOME"];
  if (xdgData && isAbsolute(xdgData)) return join(xdgData, "mise");
  const local = env["LOCALAPPDATA"];
  if (windows && local && isAbsolute(local)) return join(local, "mise");
  return join(home, ".local", "share", "mise");
}
