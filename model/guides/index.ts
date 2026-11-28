/** Every shipped profile has a guide. The record type makes a missing one a compile error. */
import type { Guide, ProfileId } from "../guide.ts";
import { guide as g10_omarchy } from "./10-omarchy.ts";
import { guide as g20_debian_bat } from "./20-debian-bat.ts";
import { guide as g20_debian_fd } from "./20-debian-fd.ts";
import { guide as g20_fedora } from "./20-fedora.ts";
import { guide as g30_macos } from "./30-macos.ts";
import { guide as g30_windows } from "./30-windows.ts";
import { guide as g30_wsl } from "./30-wsl.ts";
import { guide as gage } from "./age.ts";
import { guide as gefss } from "./efss.ts";
import { guide as gollama } from "./ollama.ts";
import { guide as gomarchy_workstation } from "./omarchy-workstation.ts";
import { guide as gosquery } from "./osquery.ts";
import { guide as gservice } from "./service.ts";
import { guide as gshare } from "./share.ts";
import { guide as gvscode } from "./vscode.ts";

export const guides: Readonly<Record<ProfileId, Guide>> = {
  "10-omarchy": g10_omarchy,
  "20-debian-bat": g20_debian_bat,
  "20-debian-fd": g20_debian_fd,
  "20-fedora": g20_fedora,
  "30-macos": g30_macos,
  "30-windows": g30_windows,
  "30-wsl": g30_wsl,
  age: gage,
  efss: gefss,
  ollama: gollama,
  "omarchy-workstation": gomarchy_workstation,
  osquery: gosquery,
  service: gservice,
  share: gshare,
  vscode: gvscode,
};
