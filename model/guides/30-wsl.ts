/** Guide for the 30-wsl profile. */
import { p } from "../doc.ts";
import type { Guide } from "../guide.ts";

export const guide: Guide = {
  id: "30-wsl",
  title: "30-wsl: WSL clipboard and Explorer",
  sections: {
    whatItIs: [
      p("Inside WSL, the Windows clipboard and Explorer are a command away."),
    ],
    whenItApplies: [p("Inside WSL (Windows Subsystem for Linux).")],
    howItWorks: [
      p(
        `It contributes two aliases to every shell's init: \`pbcopy\` for \`clip.exe\` (the Windows clipboard) and \`explorer\` for \`explorer.exe\`.`,
      ),
    ],
    install: [
      p(
        "Nothing to install; both programs come from Windows and WSL exposes them on PATH.",
      ),
    ],
    useIt: [
      p(
        `\`cat file | pbcopy\` copies to the Windows clipboard. \`explorer .\` opens the current folder in Windows Explorer.`,
      ),
    ],
    turnItOff: [
      p(
        `A shipped profile can't be switched off by editing it (the next \`workshop apply\` restores it). To override what it sets, put the same setting in \`~/.config/workshop/workshop.conf.ts\`, which wins over profile.d. To stop it applying at all, make its condition false (see _When it applies_).`,
      ),
    ],
    troubleshooting: [
      p(
        `If \`clip.exe\` isn't found, WSL's Windows PATH interop is off. Check \`[interop]\` and \`appendWindowsPath\` in \`/etc/wsl.conf\`.`,
      ),
    ],
  },
};
