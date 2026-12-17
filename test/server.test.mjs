// Starts the real server over stdio with the MCP SDK client and checks the advertised tools.
import { test } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WS = fs.mkdtempSync(path.join(os.tmpdir(), "adobe-mcp-test-"));

async function withClient(env, fn) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(ROOT, "server.mjs")],
    env: { ...process.env, ADOBE_MCP_WORKSPACE: WS, ...env },
    stderr: "pipe",
  });
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(transport);
  try {
    return await fn(client);
  } finally {
    await client.close();
  }
}

async function listTools(env = {}) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(ROOT, "server.mjs")],
    env: { ...process.env, ADOBE_MCP_WORKSPACE: WS, ...env },
    stderr: "pipe",
  });
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(transport);
  try {
    const { tools } = await client.listTools();
    const info = client.getServerVersion();
    return { names: tools.map((t) => t.name).sort(), info, instructions: client.getInstructions() };
  } finally {
    await client.close();
  }
}

test("full server advertises every tool set", async () => {
  const { names, info, instructions } = await listTools();
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  assert.equal(info.version, pkg.version);
  assert.ok(instructions && instructions.length > 100, "server instructions are sent");
  for (const prefix of ["ae_", "ps_", "ai_", "id_", "an_", "ppro_", "ame_", "ch_", "blender_", "substance_", "texture_", "vfx_", "assets_", "knowledge_"])
    assert.ok(names.some((n) => n.startsWith(prefix)), `missing ${prefix}* tools`);
  assert.ok(names.includes("run_script") && names.includes("list_scripts") && names.includes("workflow_assets"));
  for (const t of ["ppro_insert_clip", "ae_versions_from_data", "ps_replace_smart_object", "ai_data_merge", "id_data_merge", "an_export", "ame_queue_sequence", "assets_batch_rename"])
    assert.ok(names.includes(t), `missing ${t}`);
  assert.ok(names.length >= 69, `expected >= 69 tools, got ${names.length}`);
});

test("ADOBE_MCP_APPS limits the tool sets", async () => {
  const { names } = await listTools({ ADOBE_MCP_APPS: "photoshop" });
  assert.ok(names.some((n) => n.startsWith("ps_")));
  assert.ok(names.includes("ps_replace_smart_object") && names.includes("ps_batch_export"), "Photoshop production tools come with ps");
  for (const prefix of ["ae_", "ai_", "id_", "an_", "ppro_", "ame_", "assets_", "blender_", "substance_"])
    assert.ok(!names.some((n) => n.startsWith(prefix)), `${prefix}* should be filtered out`);
  assert.ok(names.includes("knowledge_search"), "knowledge tools are always on");
});

test("New app names work in ADOBE_MCP_APPS (indesign, animate, media encoder, files)", async () => {
  const { names } = await listTools({ ADOBE_MCP_APPS: "indesign,animate,media-encoder,files" });
  for (const t of ["id_get_state", "an_run_jsfl", "ame_encode_files", "ppro_insert_clip", "assets_write_metadata"]) assert.ok(names.includes(t), `missing ${t}`);
  assert.ok(!names.some((n) => n.startsWith("ps_") || n.startsWith("ai_")));
});

test("Character Animator pulls in Photoshop; Blender pulls in texture libraries", async () => {
  const { names } = await listTools({ ADOBE_MCP_APPS: "ch,blender" });
  assert.ok(names.includes("ch_build_puppet") && names.some((n) => n.startsWith("ps_")));
  assert.ok(names.includes("blender_apply_texture") && names.includes("texture_search"));
  assert.ok(!names.some((n) => n.startsWith("ae_")));
});

test("CLI --version and doctor --json run without an MCP client", async () => {
  const { execFileSync } = await import("node:child_process");
  const v = execFileSync(process.execPath, [path.join(ROOT, "server.mjs"), "--version"], { encoding: "utf8" }).trim();
  assert.match(v, /^\d+\.\d+\.\d+$/);
  let out;
  try {
    out = execFileSync(process.execPath, [path.join(ROOT, "server.mjs"), "doctor", "--json"], {
      encoding: "utf8",
      env: { ...process.env, ADOBE_MCP_WORKSPACE: WS },
    });
  } catch (e) {
    out = e.stdout; // exit 1 just means a check failed (e.g. on a runner without Adobe apps)
  }
  const report = JSON.parse(out);
  assert.equal(report.version, v);
  assert.ok(report.checks.length > 3);
});

test("setup tools: check, release notes and the guided prompt", async () => {
  await withClient({}, async (client) => {
    const names = (await client.listTools()).tools.map((t) => t.name);
    for (const t of ["adobe_setup_check", "adobe_install_panel", "adobe_whats_new"]) assert.ok(names.includes(t), `missing ${t}`);
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
    const notes = await client.callTool({ name: "adobe_whats_new", arguments: {} });
    assert.match(notes.content[0].text, new RegExp("^## " + pkg.version.replace(/\./g, "\\.")), "release notes start with this version");
    const check = JSON.parse((await client.callTool({ name: "adobe_setup_check", arguments: {} })).content[0].text);
    assert.equal(typeof check.ready, "boolean");
    assert.ok(check.checks.some((c) => c.area === "adobe-mcp"));
    const prompts = (await client.listPrompts()).prompts.map((p) => p.name);
    assert.ok(prompts.includes("setup_adobe"));
    const prompt = await client.getPrompt({ name: "setup_adobe" });
    assert.match(prompt.messages[0].content.text, /adobe_setup_check/);
  });
});

test("basic After Effects tools step aside when a companion AE bridge is installed", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "adobe-mcp-companion-"));
  const ext = process.platform === "win32"
    ? path.join(home, "AppData", "Roaming", "Adobe", "CEP", "extensions")
    : path.join(home, "Library", "Application Support", "Adobe", "CEP", "extensions");
  fs.mkdirSync(path.join(ext, "com.example.ae-bridge", "CSXS"), { recursive: true });
  fs.writeFileSync(path.join(ext, "com.example.ae-bridge", "CSXS", "manifest.xml"), "<ExtensionManifest/>");
  const env = { HOME: home, USERPROFILE: home, APPDATA: path.join(home, "AppData", "Roaming") };
  const unset = await listTools(env);
  assert.ok(unset.names.includes("ae_run_extendscript"), "nothing is hidden unless ADOBE_MCP_AE_COMPANION is set");
  const { names } = await listTools({ ...env, ADOBE_MCP_AE_COMPANION: "com.example.ae-bridge" });
  for (const t of ["ae_run_extendscript", "ae_get_state", "ae_save_frame", "ae_render_comp"]) assert.ok(!names.includes(t), `${t} should be hidden`);
  assert.ok(names.includes("ae_versions_from_data"), "our other AE tools stay");
  const other = await listTools({ ...env, ADOBE_MCP_AE_COMPANION: "com.example.not-installed" });
  assert.ok(other.names.includes("ae_run_extendscript"), "an id that isn't installed hides nothing");
});
