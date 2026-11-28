/** Guide for the 30-macos profile. */
import { p } from "../doc.ts";
import type { Guide } from "../guide.ts";

export const guide: Guide = {
  id: "30-macos",
  title: "30-macos: Homebrew on PATH",
  sections: {
    whatItIs: [
      p(
        `On Apple silicon, Homebrew installs into \`/opt/homebrew\`, which login shells don't always have on PATH. This profile puts it there.`,
      ),
    ],
    whenItApplies: [p("On macOS.")],
    howItWorks: [
      p(
        `It adds \`/opt/homebrew/bin\` and \`/opt/homebrew/sbin\` to PATH in every shell's init, only when they aren't already there.`,
      ),
    ],
    install: [
      p(
        "Nothing to install. Homebrew itself: see brew.sh. workshop only detects and advises about packages; it never installs Homebrew.",
      ),
    ],
    useIt: [
      p(
        `Nothing to run. \`brew\` and what it installs are found in every shell workshop initializes.`,
      ),
    ],
    turnItOff: [
      p(
        `A shipped profile can't be switched off by editing it (the next \`workshop apply\` restores it). To override what it sets, put the same setting in \`~/.config/workshop/workshop.conf.ts\`, which wins over profile.d. To stop it applying at all, make its condition false (see _When it applies_).`,
      ),
    ],
    troubleshooting: [
      p(
        `On an Intel Mac Homebrew lives in \`/usr/local\`, which is already on PATH; the extra entries are harmless. If \`brew\` is still missing, check \`ls /opt/homebrew/bin/brew\`.`,
      ),
    ],
  },
};
