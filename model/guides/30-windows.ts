/** Guide for the 30-windows profile. */
import { p } from "../doc.ts";
import type { Guide } from "../guide.ts";

export const guide: Guide = {
  id: "30-windows",
  title: "30-windows: which for PowerShell",
  sections: {
    whatItIs: [
      p(`A \`which\` command for PowerShell, for people with Unix fingers.`),
    ],
    whenItApplies: [p("On native Windows.")],
    howItWorks: [
      p(
        `It contributes a \`which\` alias that runs \`Get-Command\`, to PowerShell only. Bash, zsh and fish don't get it (they have their own).`,
      ),
    ],
    install: [p("Nothing to install; PowerShell is on Windows.")],
    useIt: [p(`\`which git\` prints where \`git\` comes from.`)],
    turnItOff: [
      p(
        `A shipped profile can't be switched off by editing it (the next \`workshop apply\` restores it). To override what it sets, put the same setting in \`~/.config/workshop/workshop.conf.ts\`, which wins over profile.d. To stop it applying at all, make its condition false (see _When it applies_).`,
      ),
    ],
    troubleshooting: [
      p(
        `If \`which\` runs something else, a program called \`which.exe\` is earlier on PATH; \`Get-Command which -All\` shows both.`,
      ),
    ],
  },
};
