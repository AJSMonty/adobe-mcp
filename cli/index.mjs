// CLI entry: `npx @ajsmonty/adobe-mcp <command>`. With no command, server.mjs starts the MCP server.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));

const HELP = `adobe-mcp ${PKG.version}: MCP server for After Effects, Photoshop, Illustrator, Premiere Pro,
Character Animator, Blender and Substance 3D Painter (macOS + Windows).

Usage:
  npx -y ${PKG.name}                     start the MCP server on stdio (what MCP clients run)
  npx -y ${PKG.name} doctor [--live] [--json]
                                          check apps, permissions, Premiere panel, Blender, Substance
                                          --live also runs a one-line script in each open app
  npx -y ${PKG.name} install [--client <name>] [--apps ae,ps,...] [--no-panel|--panel] [--dry-run]
                                          install the Premiere CEP panel + enable PlayerDebugMode (if Premiere is found),
                                          and optionally add the server to an MCP client config
                                          clients: claude-desktop, cursor, windsurf, claude-code
  npx -y ${PKG.name} uninstall           remove the Premiere CEP panel
  npx -y ${PKG.name} --version

Docs: https://github.com/AJSMonty/adobe-mcp#readme`;

export const CLI_COMMANDS = new Set(["doctor", "install", "uninstall", "help", "--help", "-h", "--version", "-v"]);

export function parseFlags(argv) {
  const flags = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) {
      flags._.push(a);
      continue;
    }
    const [k, v] = a.slice(2).split("=", 2);
    if (v !== undefined) flags[k] = v;
    else if (argv[i + 1] && !argv[i + 1].startsWith("--") && ["client", "apps"].includes(k)) flags[k] = argv[++i];
    else flags[k] = true;
  }
  return flags;
}

export async function main(argv) {
  const [cmd, ...rest] = argv;
  const flags = parseFlags(rest);
  switch (cmd) {
    case "--version":
    case "-v":
      console.log(PKG.version);
      return 0;
    case "help":
    case "--help":
    case "-h":
      console.log(HELP);
      return 0;
    case "doctor":
      return (await import("./doctor.mjs")).doctor(flags);
    case "install":
      return (await import("./install.mjs")).install(flags);
    case "uninstall":
      return (await import("./install.mjs")).uninstall(flags);
    default:
      console.error(`Unknown command "${cmd}".\n\n${HELP}`);
      return 1;
  }
}
