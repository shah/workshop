/** Guide for the 20-debian-bat profile. */
import { p } from "../doc.ts";
import type { Guide } from "../guide.ts";

export const guide: Guide = {
  id: "20-debian-bat",
  title: "20-debian-bat: bat under its Debian name",
  sections: {
    whatItIs: [
      p(
        `Debian and Ubuntu package \`bat\` as the command \`batcat\` because another program already owns the name \`bat\`. This profile adds a \`bat\` alias to \`batcat\` so upstream documentation and your muscle memory work.`,
      ),
    ],
    whenItApplies: [
      p(
        `On Debian or a Debian-like distribution, when \`batcat\` is on PATH and a real \`bat\` is not.`,
      ),
    ],
    howItWorks: [
      p(
        `It contributes one alias, \`bat\` for \`batcat\`, to every shell's init. Once a real \`bat\` exists (for example \`bat\` is a default workshop tool installed through mise), the condition turns false and the alias disappears on the next shell start.`,
      ),
    ],
    install: [
      p(
        `\`sudo apt-get install bat\` provides \`batcat\`. Or use mise: \`workshop apply\` installs the real \`bat\` by default, which makes this profile unnecessary.`,
      ),
    ],
    useIt: [p(`Type \`bat file.txt\`.`)],
    turnItOff: [
      p(
        `A shipped profile can't be switched off by editing it (the next \`workshop apply\` restores it). To override what it sets, put the same setting in \`~/.config/workshop/workshop.conf.ts\`, which wins over profile.d. To stop it applying at all, make its condition false (see _When it applies_).`,
      ),
    ],
    troubleshooting: [
      p(
        `\`bat: command not found\` means \`batcat\` isn't installed either; install the package above. If \`bat\` runs a different program, something else is first on PATH: \`type -a bat\`.`,
      ),
    ],
  },
};
