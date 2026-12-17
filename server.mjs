#!/usr/bin/env node
/**
 * adobe-mcp — Model Context Protocol server for Adobe Creative Cloud, Blender and Substance 3D Painter
 * (macOS and Windows).
 *
 * Bridges MCP tool calls into each app's scripting engine:
 *   AE                 → macOS: osascript DoScript · Windows: AfterFX.exe -r            → ExtendScript
 *   Photoshop / Illus. → macOS: osascript do javascript · Windows: COM DoJavaScriptFile → ExtendScript
 *   InDesign           → macOS: osascript do script · Windows: COM DoScript                → ExtendScript
 *   Animate            → .jsfl handed to Animate on the command line (result via file)
 *   Media Encoder      → through Premiere's app.encoder (ame_* tools)
 *   Premiere Pro       → mcp-bridge CEP panel (command-file handoff, both OSes)
 *   Character Animator → integrated around (PSD puppet authoring via Photoshop)
 *   Blender            → Python (bpy) via live add-on socket or headless background process
 *   Substance 3D Painter → Python via remote scripting (HTTP, port 60041)
 *   Poly Haven / ambientCG → free CC0 texture + HDRI libraries (HTTPS APIs, local cache)
 *
 * `npx @ajsmonty/adobe-mcp doctor|install|--help` runs the CLI instead of the server.
 * ADOBE_MCP_APPS=ae,ps,... limits which app tool sets are registered (default: all).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));

// ---- CLI mode --------------------------------------------------------------------------
const { CLI_COMMANDS, main } = await import("./cli/index.mjs");
const cmd = process.argv[2];
if (cmd && CLI_COMMANDS.has(cmd)) process.exit(await main(process.argv.slice(2)));

// ---- server mode -----------------------------------------------------------------------
const { McpServer } = await import("@modelcontextprotocol/sdk/server/mcp.js");
const { StdioServerTransport } = await import("@modelcontextprotocol/sdk/server/stdio.js");
const { register: registerWorkflow, makeRegisterAsset } = await import("./workflow/workflow.mjs");
const { register: registerKnowledge, instructionsDigest } = await import("./knowledge/knowledge.mjs");
const { register: registerSetup } = await import("./workflow/setup.mjs");
const { instrument } = await import("./core/telemetry.mjs");

/** Tool sets that can be switched with ADOBE_MCP_APPS: each is a list of [module, export]. Workflow + knowledge are always on. */
export const MODULES = {
  ae: [["./adapters/ae.mjs", "register"], ["./adapters/ae_more.mjs", "register"]],
  ps: [["./adapters/ps.mjs", "register"], ["./adapters/ps_ai_more.mjs", "registerPS"]],
  ai: [["./adapters/ai.mjs", "register"], ["./adapters/ps_ai_more.mjs", "registerAI"]],
  id: [["./adapters/id.mjs", "register"]],
  ppro: [["./adapters/ppro.mjs", "register"], ["./adapters/ppro_more.mjs", "register"]],
  an: [["./adapters/an.mjs", "register"]],
  ch: [["./adapters/ch.mjs", "register"]],
  blender: [["./adapters/blender.mjs", "register"]],
  substance: [["./adapters/substance.mjs", "register"]],
  textures: [["./adapters/texlib.mjs", "register"]],
  vfx: [["./workflow/vfx.mjs", "register"]],
  files: [["./adapters/assets.mjs", "register"]],
};
const ALIASES = {
  aftereffects: "ae", photoshop: "ps", illustrator: "ai", indesign: "id", premiere: "ppro", premierepro: "ppro",
  mediaencoder: "ppro", ame: "ppro", animate: "an", characteranimator: "ch", texlib: "textures", assets: "files",
};

function enabledModules(spec = process.env.ADOBE_MCP_APPS) {
  if (!spec || !spec.trim() || spec.trim() === "all") return Object.keys(MODULES);
  const wanted = new Set();
  for (const raw of spec.split(/[\s,]+/).filter(Boolean)) {
    const k = ALIASES[raw.toLowerCase().replace(/[-_ ]/g, "")] || raw.toLowerCase();
    if (MODULES[k]) wanted.add(k);
    else console.error(`adobe-mcp: ignoring unknown app "${raw}" in ADOBE_MCP_APPS (valid: ${Object.keys(MODULES).join(", ")})`);
  }
  // Character Animator puppets are authored in Photoshop; Blender texturing uses the texture libraries.
  if (wanted.has("ch")) wanted.add("ps");
  if (wanted.has("blender")) wanted.add("textures");
  return Object.keys(MODULES).filter((k) => wanted.has(k));
}

const enabled = enabledModules();
const server = new McpServer({ name: "adobe-mcp", version: PKG.version }, { instructions: instructionsDigest() });
const flush = instrument(server, { version: PKG.version, apps: enabled });

// When a companion After Effects bridge (ADOBE_MCP_AE_COMPANION) is installed, hide our basic AE
// tools that it covers, so Claude doesn't get two overlapping sets. Our other AE tools stay.
const { companionInstalled, SUPERSEDED_BY_COMPANION } = await import("./core/ae-companion.mjs");
if (companionInstalled()) {
  const reg = server.registerTool.bind(server);
  server.registerTool = (name, def, handler) => {
    const tool = reg(name, def, handler);
    if (SUPERSEDED_BY_COMPANION.has(name)) tool.disable();
    return tool;
  };
}

const ctx = {
  text: (obj) => ({
    content: [{ type: "text", text: typeof obj === "string" ? obj : JSON.stringify(obj, null, 2) }],
  }),
  errText: (e) => ({
    content: [{ type: "text", text: `ERROR: ${e.message || e}` }],
    isError: true,
  }),
  registerAsset: makeRegisterAsset(),
};

for (const k of enabled) for (const [file, fn] of MODULES[k]) (await import(file))[fn](server, ctx);
registerWorkflow(server, ctx);
registerKnowledge(server, ctx);
registerSetup(server, ctx);

const shutdown = async () => {
  await flush();
  process.exit(0);
};
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
process.stdin.once("end", shutdown);

await server.connect(new StdioServerTransport());
console.error(`adobe-mcp ${PKG.version} ready on ${process.platform} (${enabled.join(", ")} + workflow + knowledge + setup)`);
