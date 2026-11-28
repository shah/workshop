/** Guide for the efss profile. */
import { p } from "../doc.ts";
import type { Guide } from "../guide.ts";

export const guide: Guide = {
  id: "efss",
  title: "efss: Cloud files, mirrored",
  sections: {
    whatItIs: [
      p(
        `The \`workshop efss\` command group (enterprise file sync and share). It connects OneDrive, SharePoint, Google Drive, Box, Dropbox, SMB, SFTP or WebDAV through [rclone](https://rclone.org) and mirrors each into an ordinary folder under \`~/efss/<name>\`. There is no FUSE mount (FUSE is brittle: it hangs when the network drops), so everything works on plain files.`,
      ),
    ],
    whenItApplies: [
      p(
        `Wherever \`rclone\` is on PATH. Without it the group is listed but exits 2 and says how to get rclone.`,
      ),
    ],
    howItWorks: [
      p(
        `rclone does every sign-in in your browser; workshop never sees a token, stores the rclone config at \`$XDG_CONFIG_HOME/workshop/rclone.conf\`, and keeps its own bookkeeping in \`efss.json\`. Each connection is read-only by default (\`--read\`); \`--read-write\` chooses read-write at connect time, using read-only token scopes where the provider has them, and \`push\` refuses otherwise. \`pull\` copies new and changed files down and never deletes; \`pull --mirror\` also removes local files the provider doesn't have, previewing until \`--yes\`. \`push\` previews until \`--yes\`; \`push --delete\` also needs \`--max-delete <n>\`. \`schedule <name> <30m|6h|1d|off>\` writes a systemd user timer that runs \`pull\`.`,
      ),
    ],
    install: [
      p(
        `\`workshop profile catalog efss\` prints the command for your package manager, or set \`tools: { rclone: "latest" }\` in \`workshop.conf.ts\` and run \`workshop apply\`.`,
      ),
    ],
    useIt: [
      p(
        `\`workshop efss connect onedrive\` (add \`--read-write\` if you want to push), sign in when the browser opens, then \`workshop efss pull onedrive\`. \`workshop efss list\`, \`status\`, and \`folder <name>\` (prints the local path) show what you have. \`workshop efss schedule onedrive 6h\` keeps it fresh. \`workshop efss remove <name>\` forgets the connection and its sign-in; local files stay, and you should also revoke access at the provider.`,
      ),
    ],
    turnItOff: [
      p(
        `\`workshop efss schedule <name> off\` stops a timer. \`workshop efss remove <name>\` forgets a connection. Uninstalling rclone makes the group inactive. A shipped profile can't be switched off by editing it (the next \`workshop apply\` restores it). To override what it sets, put the same setting in \`~/.config/workshop/workshop.conf.ts\`, which wins over profile.d. To stop it applying at all, make its condition false (see _When it applies_).`,
      ),
    ],
    troubleshooting: [
      p(
        `\`connect\` refuses under an AI agent because only you can sign in. A sign-in that expired shows in \`workshop efss status --online\`; run \`connect\` again for that provider. systemd timers need a systemd user session (not available on macOS or inside most containers).`,
      ),
    ],
  },
};
