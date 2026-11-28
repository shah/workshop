/** Guide for the 20-debian-fd profile. */
import { p } from "../doc.ts";
import type { Guide } from "../guide.ts";

export const guide: Guide = {
  id: "20-debian-fd",
  title: "20-debian-fd: fd under its Debian name",
  sections: {
    whatItIs: [
      p(
        `Debian and Ubuntu package \`fd\` as the command \`fdfind\`. This profile makes the upstream name \`fd\` work, which is what you'd type. fzf's file and directory pickers (Ctrl-T and Alt-C) run in their own shell, where aliases don't exist, so workshop's fzf setup looks for \`fdfind\` directly and doesn't depend on this alias.`,
      ),
    ],
    whenItApplies: [
      p(
        `On Debian or a Debian-like distribution, when \`fdfind\` is on PATH and a real \`fd\` is not.`,
      ),
    ],
    howItWorks: [
      p(
        `It adds an alias \`fd\` for \`fdfind\` to every shell's init. A real \`fd\` (a default workshop tool through mise) makes this profile unnecessary and the alias disappears on the next shell start.`,
      ),
    ],
    install: [p(`\`sudo apt-get install fd-find\`.`)],
    useIt: [p(`Type \`fd pattern\`.`)],
    turnItOff: [
      p(
        `A shipped profile can't be switched off by editing it (the next \`workshop apply\` restores it). To override what it sets, put the same setting in \`~/.config/workshop/workshop.conf.ts\`, which wins over profile.d. To stop it applying at all, make its condition false (see _When it applies_).`,
      ),
    ],
    troubleshooting: [
      p(
        `Aliases don't apply to scripts; call \`fdfind\` there. If \`fd\` is still missing in a shell, start a new one so the init is re-read.`,
      ),
    ],
  },
};
