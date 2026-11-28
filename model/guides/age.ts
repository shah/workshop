/** Guide for the age profile. */
import { p } from "../doc.ts";
import type { Guide } from "../guide.ts";

export const guide: Guide = {
  id: "age",
  title: "age: Encrypted config backup",
  sections: {
    whatItIs: [
      p(
        `The \`workshop vault\` command group: a passphrase-encrypted snapshot of your private \`workshop.conf.ts\`, made with [age](https://github.com/FiloSottile/age). The config holds personal values that are not in git, so this is the way to keep a recoverable copy.`,
      ),
    ],
    whenItApplies: [
      p(
        `Wherever the \`age\` command is on PATH. Without it \`workshop vault\` is still listed but exits 2 and says how to get age.`,
      ),
    ],
    howItWorks: [
      p(
        `\`backup\` asks age to encrypt the config. age prompts for the passphrase on your terminal; workshop never sees, stores or logs it, and refuses to run for an AI agent. The snapshot is a file you can put anywhere (cloud folder, USB stick). \`verify\` opens a snapshot with its passphrase and compares it to the current config. \`restore\` previews and changes nothing until \`--yes\`, and keeps the old file as a backup.`,
      ),
    ],
    install: [
      p(
        `Your package manager (\`workshop profile catalog age\` prints the command for this machine), or set \`tools: { age: "latest" }\` in \`workshop.conf.ts\` and run \`workshop apply\` so mise installs it.`,
      ),
    ],
    useIt: [
      p(
        `\`workshop vault status\` shows when the last backup was made and whether the config changed since. \`workshop vault backup\` makes one (add \`--to <dir>\` to choose the folder). \`workshop vault verify <file>\` checks it. \`workshop vault restore <file> --yes\` brings it back.`,
      ),
    ],
    turnItOff: [
      p(
        `Uninstall age, or don't run the commands; nothing happens on its own. A shipped profile can't be switched off by editing it (the next \`workshop apply\` restores it). To override what it sets, put the same setting in \`~/.config/workshop/workshop.conf.ts\`, which wins over profile.d. To stop it applying at all, make its condition false (see _When it applies_).`,
      ),
    ],
    troubleshooting: [
      p(
        `Forgot the passphrase: it can't be recovered; make a new backup. \`restore\` says the file is not an age file: you passed the wrong path. Under an agent the commands refuse by design.`,
      ),
    ],
  },
};
