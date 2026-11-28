/** Guide for the ollama profile. */
import { p } from "../doc.ts";
import type { Guide } from "../guide.ts";

export const guide: Guide = {
  id: "ollama",
  title: "ollama: Local models",
  sections: {
    whatItIs: [
      p(
        `The \`workshop ollama\` command group: is the local [ollama](https://ollama.com) server answering, which models does it have, and pull more.`,
      ),
    ],
    whenItApplies: [
      p(
        `Wherever the \`ollama\` command is on PATH. A machine without local models stays lean; the group is listed but exits 2.`,
      ),
    ],
    howItWorks: [
      p(
        `\`status\` asks the local server and lists its models. \`pull <model>\` runs \`ollama pull\`, which can download gigabytes, so workshop refuses to do it for an AI agent and refuses names that look like options.`,
      ),
    ],
    install: [
      p(
        `\`workshop profile catalog ollama\` prints the package command where one exists (Homebrew, Arch, winget). On other systems use the installer on ollama.com.`,
      ),
    ],
    useIt: [
      p(
        `\`workshop ollama status\` (add \`--json\` for scripts), \`workshop ollama pull llama3.2\`, \`workshop ollama pull qwen2.5-coder:7b\`.`,
      ),
    ],
    turnItOff: [
      p(
        `Uninstall ollama. A shipped profile can't be switched off by editing it (the next \`workshop apply\` restores it). To override what it sets, put the same setting in \`~/.config/workshop/workshop.conf.ts\`, which wins over profile.d. To stop it applying at all, make its condition false (see _When it applies_).`,
      ),
    ],
    troubleshooting: [
      p(
        `\`status\` says the server isn't answering: start it (\`ollama serve\`, or the desktop app, or \`systemctl start ollama\`). Large pulls can take long on slow links; run them in a separate terminal.`,
      ),
    ],
  },
};
