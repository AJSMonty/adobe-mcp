// Setup from inside the chat, for people who never open a terminal: the same checks and installer
// as `npx @ajsmonty/adobe-mcp doctor` / `install`, as tools, plus a guided prompt and release notes.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** The newest `count` sections of CHANGELOG.md (each starts with "## "). */
export function latestNotes(markdown, count = 1) {
  const parts = markdown.split(/\n(?=## )/).filter((p) => p.startsWith("## "));
  return parts.slice(0, Math.max(1, count)).join("\n").trim();
}

export function register(server, { text, errText }) {
  server.registerTool(
    "adobe_setup_check",
    {
      title: "Check Adobe setup",
      description:
        "Check this computer for everything the Adobe tools need: which Adobe apps (and Blender, Substance) are installed " +
        "and running, the MCP Bridge panel for Premiere Pro and After Effects, PlayerDebugMode, After Effects' scripting " +
        "preference, Windows COM, and any companion After Effects bridge. Each problem comes with its fix. live: true also runs a " +
        "one-line script in each open app. Start here when an Adobe tool fails or when someone asks to set things up.",
      inputSchema: { live: z.boolean().optional().describe("Also run a real one-line script in each open app (default false).") },
    },
    async ({ live }) => {
      try {
        const { collectChecks } = await import("../cli/doctor.mjs");
        const checks = await collectChecks({ live: !!live });
        const problems = checks.filter((c) => c.status === "fail");
        return text({ ready: problems.length === 0, problems: problems.length, checks });
      } catch (e) {
        return errText(e);
      }
    }
  );

  server.registerTool(
    "adobe_install_panel",
    {
      title: "Install the MCP Bridge panel",
      description:
        "Install the MCP Bridge panel for Premiere Pro and After Effects and turn on PlayerDebugMode (needed for unsigned " +
        "panels). Writes only to the user's own Adobe extensions folder and preferences. Premiere needs the panel; After " +
        "Effects uses it when present (faster, and no scripting preference or Automation prompt). Ask the user before " +
        "running it, and tell them to restart Premiere / After Effects afterwards.",
      inputSchema: {
        dry_run: z.boolean().optional().describe("Only report what would change (default false)."),
        force: z.boolean().optional().describe("Install even if neither Premiere Pro nor After Effects is found."),
      },
    },
    async ({ dry_run, force }) => {
      try {
        const { install } = await import("../cli/install.mjs");
        const lines = [];
        const sink = { log: (m) => lines.push(String(m).trim()), error: (m) => lines.push("ERROR: " + String(m).trim()) };
        const code = await install({ "dry-run": !!dry_run, panel: !!force }, sink);
        return text({ ok: code === 0, steps: lines.filter(Boolean) });
      } catch (e) {
        return errText(e);
      }
    }
  );

  server.registerTool(
    "adobe_whats_new",
    {
      title: "What's new in adobe-mcp",
      description: "Release notes for this version of the Adobe tools; versions > 1 also shows earlier releases.",
      inputSchema: { versions: z.number().int().min(1).max(20).optional().describe("How many releases to show (default 1).") },
    },
    async ({ versions }) => {
      try {
        return text(latestNotes(fs.readFileSync(path.join(ROOT, "CHANGELOG.md"), "utf8"), versions ?? 1));
      } catch (e) {
        return errText(e);
      }
    }
  );

  server.registerPrompt(
    "setup_adobe",
    {
      title: "Set up Adobe for Claude",
      description: "Guided walkthrough: check this computer, then help finish the one-time setup.",
    },
    () => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text:
              "Help me set up the Adobe tools. Call adobe_setup_check, then explain what's ready and what isn't in plain " +
              "words, one line per app I have installed. For each problem, give the fix. If the MCP Bridge panel is " +
              "missing or out of date, offer to run adobe_install_panel, and only run it if I say yes. Things I must do " +
              "inside an Adobe app (a preference, restarting it), give me the exact menu path. Finish by suggesting one " +
              "small thing to try in an app that's ready.",
          },
        },
      ],
    })
  );
}
