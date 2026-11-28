/** Guide for the 20-fedora profile. */
import { p } from "../doc.ts";
import type { Guide } from "../guide.ts";

export const guide: Guide = {
  id: "20-fedora",
  title: "20-fedora: Fedora full upgrade alias",
  sections: {
    whatItIs: [
      p(
        "One short command for the refresh-and-upgrade you run all the time on Fedora.",
      ),
    ],
    whenItApplies: [
      p("On Fedora and distributions like it (RHEL, CentOS, Rocky, Alma)."),
    ],
    howItWorks: [
      p(
        `It contributes the alias \`dnfu\` for \`sudo dnf upgrade --refresh\` to every shell's init.`,
      ),
    ],
    install: [p(`Nothing to install; \`dnf\` is part of the distribution.`)],
    useIt: [
      p(
        `Run \`dnfu\`. It asks for your sudo password and upgrades everything.`,
      ),
    ],
    turnItOff: [
      p(
        `Define your own \`dnfu\` under \`aliases\` in \`workshop.conf.ts\` to change it. A shipped profile can't be switched off by editing it (the next \`workshop apply\` restores it). To override what it sets, put the same setting in \`~/.config/workshop/workshop.conf.ts\`, which wins over profile.d. To stop it applying at all, make its condition false (see _When it applies_).`,
      ),
    ],
    troubleshooting: [
      p(
        `\`dnfu: command not found\` in a running shell means the shell started before the profile applied; open a new one or run \`workshop update\`.`,
      ),
    ],
  },
};
