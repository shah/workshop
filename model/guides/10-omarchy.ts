/** Guide for the 10-omarchy profile. */
import { p } from "../doc.ts";
import type { Guide } from "../guide.ts";

export const guide: Guide = {
  id: "10-omarchy",
  title: "10-omarchy: Omarchy workspaces root",
  sections: {
    whatItIs: [
      p(
        `Omarchy keeps work under \`~/Work\`. This profile makes that the place \`workshop git\` clones and registers checkouts, so you don't have two workspaces roots.`,
      ),
    ],
    whenItApplies: [
      p(
        `On an Omarchy machine (workshop detects Omarchy and \`workshop whoami\` shows what it found).`,
      ),
    ],
    howItWorks: [
      p(
        `It sets \`workspacesHome\` to \`~/Work\`. Precedence, lowest to highest: built-in default (\`~/workspaces\`), this profile, \`workshop.conf.ts\`, then your private \`profile.d\`. The environment variable \`$WORKSPACES_HOME\` beats all of them.`,
      ),
    ],
    install: [p("Nothing to install.")],
    useIt: [
      p(
        `Nothing to run. \`workshop git list\` shows checkouts under \`~/Work\`, and \`workshop git add owner/repo\` clones to \`~/Work/github.com/owner/repo\`.`,
      ),
    ],
    turnItOff: [
      p(
        `Set \`workspacesHome\` in \`workshop.conf.ts\`, or export \`WORKSPACES_HOME\`. A shipped profile can't be switched off by editing it (the next \`workshop apply\` restores it). To override what it sets, put the same setting in \`~/.config/workshop/workshop.conf.ts\`, which wins over profile.d. To stop it applying at all, make its condition false (see _When it applies_).`,
      ),
    ],
    troubleshooting: [
      p(
        `If checkouts appear under \`~/workspaces\`, run \`workshop whoami --json\` and check the platform facts say Omarchy; \`workshop plan --explain\` names the layer that set the root. Existing checkouts are never moved.`,
      ),
    ],
  },
};
