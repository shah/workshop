/** Guide for the omarchy-workstation profile. */
import { p } from "../doc.ts";
import type { Guide } from "../guide.ts";

export const guide: Guide = {
  id: "omarchy-workstation",
  title: "omarchy-workstation: Omarchy workstation",
  sections: {
    whatItIs: [
      p(
        "Everything an Omarchy owner with the Hyprland Lua configuration would want from workshop in the desktop itself: an workshop entry in the Omarchy menu, a key binding that opens it, and Gmail, WhatsApp and Discord as web apps. It holds nothing private: no work accounts, tenants or private URLs, and it doesn't change your default browser (that is a choice for your own private profile).",
      ),
    ],
    whenItApplies: [
      p(
        `On an Omarchy machine where \`~/.config/hypr/hyprland.lua\` exists (the Lua configuration). Without that file it stays off.`,
      ),
    ],
    howItWorks: [
      p(
        `Only managed, marked blocks and files of its own: (1) \`~/.config/hypr/workshop.auto.lua\` binds Super+Alt+M to the workshop menu; (2) a marked block in \`~/.config/hypr/bindings.lua\` loads that file; (3) a marked block just inside the object of \`~/.config/omarchy/extensions/omarchy-menu.jsonc\` adds the workshop menu (Doctor, Preview changes, Who is signed in, Update, Apply); (4) after-apply commands run \`omarchy webapp install\` for Gmail, WhatsApp and Discord, each skipped when its \`.desktop\` file already exists. It also recommends \`rclone\` and \`age\`, which \`workshop doctor\` shows. \`workshop uninstall\` removes every block and file it added.`,
      ),
    ],
    install: [
      p(
        `Nothing to install beyond Omarchy itself. For the optional features: \`workshop profile catalog efss\` and \`workshop profile catalog age\`.`,
      ),
    ],
    useIt: [
      p(
        "Press Super+Alt+M or open the Omarchy menu and choose workshop. Actions open in a terminal that waits for Enter so you can read the result.",
      ),
    ],
    turnItOff: [
      p(
        `Remove the \`exists\` condition by deleting \`~/.config/hypr/hyprland.lua\` (not recommended), or run \`workshop uninstall\` to remove the blocks. A shipped profile can't be switched off by editing it (the next \`workshop apply\` restores it). To override what it sets, put the same setting in \`~/.config/workshop/workshop.conf.ts\`, which wins over profile.d. To stop it applying at all, make its condition false (see _When it applies_).`,
      ),
    ],
    troubleshooting: [
      p(
        `Binding doesn't work: reload Hyprland (\`hyprctl reload\`) and check \`~/.config/hypr/bindings.lua\` has the marked workshop block. Menu entry missing: check the JSONC file still parses and the block sits inside the top-level object. A web app that exists is never reinstalled.`,
      ),
    ],
  },
};
