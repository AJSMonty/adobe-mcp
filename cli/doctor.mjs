// `doctor`: one command that answers "why isn't it working?" for every app.
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import {
  IS_WIN,
  IS_MAC,
  PLATFORM_LABEL,
  findAdobeInstallDirs,
  aeExecutable,
  cepExtensionsDir,
  CSXS_VERSIONS,
  runningProcesses,
  isAppRunning,
  blenderCandidates,
  substanceLaunchHint,
  run,
} from "../core/platform.mjs";
import { PANEL_ID } from "./install.mjs";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
import { PKG } from "./index.mjs";

const APPS = [
  { key: "ae", label: "After Effects", pattern: /^Adobe After Effects/i },
  { key: "ps", label: "Photoshop", pattern: /^Adobe Photoshop/i },
  { key: "ai", label: "Illustrator", pattern: /^Adobe Illustrator/i },
  { key: "ppro", label: "Premiere Pro", pattern: /^Adobe Premiere Pro/i },
  { key: "id", label: "InDesign", pattern: /^Adobe InDesign/i },
  { key: "an", label: "Animate", pattern: /^Adobe Animate/i },
  { key: "ame", label: "Media Encoder", pattern: /^Adobe Media Encoder/i },
  { key: "ch", label: "Character Animator", pattern: /^Adobe Character Animator/i },
  { key: "substance", label: "Substance 3D Painter", pattern: /^Adobe Substance 3D Painter/i },
];

function portOpen(port, timeoutMs = 400) {
  return new Promise((resolve) => {
    const s = net.createConnection({ host: "127.0.0.1", port });
    const done = (v) => {
      s.destroy();
      resolve(v);
    };
    s.setTimeout(timeoutMs, () => done(false));
    s.once("connect", () => done(true));
    s.once("error", () => done(false));
  });
}

/** AE stores "Allow Scripts to Write Files" in its Prefs.txt; true/false, or null if no prefs found. */
export function aeScriptingPref(home = os.homedir(), env = process.env) {
  const base = IS_WIN
    ? path.join(env.APPDATA || path.join(home, "AppData", "Roaming"), "Adobe", "After Effects")
    : path.join(home, "Library", "Preferences", "Adobe", "After Effects");
  let versions = [];
  try {
    versions = fs.readdirSync(base).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  } catch {
    return null;
  }
  for (const v of versions.reverse()) {
    let files = [];
    try {
      files = fs.readdirSync(path.join(base, v)).filter((f) => /Prefs\.txt$/i.test(f) && !/indep/i.test(f));
    } catch {
      continue;
    }
    for (const f of files) {
      const txt = fs.readFileSync(path.join(base, v, f), "utf8");
      const m = txt.match(/"Pref_SCRIPTING_FILE_NETWORK_SECURITY"\s*=\s*0?(\d)/);
      if (m) return { version: v, enabled: m[1] === "1" };
    }
  }
  return null;
}

async function playerDebugMode() {
  const on = [];
  for (const v of CSXS_VERSIONS) {
    if (IS_MAC) {
      const r = await run("defaults", ["read", `com.adobe.CSXS.${v}`, "PlayerDebugMode"]);
      if (r.ok && r.stdout.trim() === "1") on.push(v);
    } else if (IS_WIN) {
      const r = await run("reg", ["query", `HKCU\\Software\\Adobe\\CSXS.${v}`, "/v", "PlayerDebugMode"]);
      if (r.ok && /PlayerDebugMode\s+REG_SZ\s+1/i.test(r.stdout)) on.push(v);
    }
  }
  return on;
}

/** Every check as data: [{status: ok|warn|fail|info, area, message, fix?}]. Prints nothing. */
export async function collectChecks(flags = {}) {
  const checks = [];
  const add = (status, area, message, fix) => checks.push({ status, area, message, ...(fix ? { fix } : {}) });

  // --- environment -------------------------------------------------------
  add("ok", "adobe-mcp", `version ${PKG.version}, Node ${process.versions.node}, ${PLATFORM_LABEL} ${os.release()}`);
  const major = Number(process.versions.node.split(".")[0]);
  if (major < 18) add("fail", "node", `Node ${process.versions.node} is too old`, "Install Node 18 or newer from nodejs.org.");
  if (!IS_MAC && !IS_WIN)
    add("warn", "platform", `${PLATFORM_LABEL}: Adobe apps are unavailable here; Blender and texture tools still work.`);

  const { WORKSPACE } = await import("../core/workspace.mjs");
  try {
    fs.accessSync(WORKSPACE, fs.constants.W_OK);
    add("ok", "workspace", WORKSPACE);
  } catch {
    add("fail", "workspace", `${WORKSPACE} is not writable`, "Set ADOBE_MCP_WORKSPACE to a writable folder.");
  }

  // --- Adobe apps ---------------------------------------------------------
  const procs = await runningProcesses();
  const installed = {};
  for (const app of APPS) {
    const dirs = IS_MAC || IS_WIN ? findAdobeInstallDirs(app.pattern) : [];
    installed[app.key] = dirs.length > 0;
    if (!dirs.length) {
      add("info", app.label, "not installed (tools for it will report that when called)");
      continue;
    }
    const running = await isAppRunning(app.key, procs);
    add("ok", app.label, `${path.basename(dirs[dirs.length - 1])}${running ? ", running" : ", not running"}`);
  }

  const { panelAlive } = await import("../core/bridge.mjs");
  if (installed.ae) {
    const aePanel = panelAlive("ae");
    if (aePanel) add("ok", "After Effects", "MCP Bridge panel is running: scripts go through it (no scripting preference or Automation prompt needed)");
    else add("info", "After Effects", "MCP Bridge panel not running, so scripts use the fallback route below", `Run \`npx -y ${PKG.name} install\` and restart After Effects; the panel then starts by itself.`);
    if (IS_WIN && !aeExecutable() && !aePanel)
      add("fail", "After Effects", "AfterFX.exe not found", "Set AE_EXE to the full path of AfterFX.exe.");
    const pref = aeScriptingPref();
    if (aePanel) {
      // The panel route doesn't need the preference; nothing to check.
    } else if (pref?.enabled === false)
      add(
        "fail",
        "After Effects",
        `"Allow Scripts to Write Files and Access Network" is off (prefs ${pref.version})`,
        "AE → Preferences → Scripting & Expressions → tick it, then restart AE."
      );
    else if (pref?.enabled) add("ok", "After Effects", `scripting file access enabled (prefs ${pref.version})`);
    else add("warn", "After Effects", "could not read AE prefs to confirm scripting file access", "Make sure Preferences → Scripting & Expressions → \"Allow Scripts to Write Files and Access Network\" is ticked.");
  }

  if (installed.ppro || installed.ae) {
    const panel = path.join(cepExtensionsDir(), PANEL_ID);
    const needed = installed.ppro ? "fail" : "info"; // Premiere can't work without it; AE has a fallback
    if (fs.existsSync(path.join(panel, "CSXS", "manifest.xml"))) {
      const v = (fs.readFileSync(path.join(panel, "CSXS", "manifest.xml"), "utf8").match(/ExtensionBundleVersion="([^"]+)"/) || [])[1];
      const current = (fs.readFileSync(path.join(ROOT, "cep", "mcp-bridge", "CSXS", "manifest.xml"), "utf8").match(/ExtensionBundleVersion="([^"]+)"/) || [])[1];
      if (v && current && v !== current)
        add("warn", "MCP Bridge panel", `installed version ${v} is older than this release's ${current}`, `Run: npx -y ${PKG.name} install`);
      else add("ok", "MCP Bridge panel", `installed at ${panel}`);
    } else add(needed, "MCP Bridge panel", "not installed", `Run: npx -y ${PKG.name} install`);
    const dbg = await playerDebugMode();
    if (dbg.length) add("ok", "MCP Bridge panel", `PlayerDebugMode on for CSXS ${dbg.join(", ")}`);
    else add(needed, "MCP Bridge panel", "PlayerDebugMode is off, so the apps won't load the unsigned panel", `Run: npx -y ${PKG.name} install`);
    if (installed.ppro) {
      if (panelAlive("ppro")) add("ok", "Premiere panel", "running (heartbeat fresh)");
      else add("info", "Premiere panel", "not running", "It starts when Premiere opens; or open Window → Extensions → MCP Bridge.");
    }
  }

  const { companionInstalled, companionId, SUPERSEDED_BY_COMPANION } = await import("../core/ae-companion.mjs");
  if (companionInstalled())
    add("info", "After Effects companion", `${companionId()} is installed: ${[...SUPERSEDED_BY_COMPANION].join(", ")} are hidden so Claude uses its After Effects tools`, "Unset ADOBE_MCP_AE_COMPANION to show them.");
  else if (companionId())
    add("info", "After Effects companion", `ADOBE_MCP_AE_COMPANION is set to ${companionId()}, but that extension isn't installed, so all AE tools are shown`);

  if (IS_MAC && (installed.ae || installed.ps || installed.ai))
    add(
      "info",
      "macOS Automation",
      "the first tool call per app (and per MCP client) asks for Automation permission: click Allow",
      "If you clicked Don't Allow: System Settings → Privacy & Security → Automation → enable the Adobe app under your MCP client."
    );
  if (installed.ame && !installed.ppro)
    add("warn", "Media Encoder", "the ame_* tools reach Media Encoder through Premiere Pro, which isn't installed");
  if (IS_WIN && (installed.ps || installed.ai || installed.id)) {
    const cs = await run("cscript.exe", ["//nologo", "//?"]);
    if (cs.ok || /usage/i.test(cs.stdout + cs.stderr)) add("ok", "Windows COM", "cscript.exe available for Photoshop/Illustrator/InDesign COM");
    else add("fail", "Windows COM", "cscript.exe (Windows Script Host) is unavailable", "Ask IT to allow Windows Script Host; it is needed for Photoshop, Illustrator and InDesign.");
    add("info", "Windows COM", "run the Adobe apps and your MCP client at the same privilege level (both normal, or both as administrator)");
  }

  // --- 3D ------------------------------------------------------------------
  const blender = process.env.BLENDER_PATH || blenderCandidates().find((c) => fs.existsSync(c));
  if (blender) add("ok", "Blender", `background mode: ${blender}`);
  else add("info", "Blender", "no install found in the default locations", "Install Blender, put it on PATH, or set BLENDER_PATH.");
  const bport = Number(process.env.BLENDER_MCP_PORT || 9877);
  if (await portOpen(bport)) add("ok", "Blender", `live add-on answering on 127.0.0.1:${bport}`);
  else add("info", "Blender", `live add-on not answering on :${bport}`, "Optional: install bridges/blender/adobe_mcp_bridge.py as a Blender add-on.");
  const sport = Number(process.env.SUBSTANCE_PAINTER_PORT || 60041);
  if (await portOpen(sport)) add("ok", "Substance Painter", `remote scripting answering on :${sport}`);
  else if (installed.substance)
    add("info", "Substance Painter", `remote scripting not answering on :${sport}`, `Start Painter with: ${substanceLaunchHint()}`);

  // --- live round trip ------------------------------------------------------
  if (flags.live) {
    const { runJSX } = await import("../core/bridge.mjs");
    for (const [key, label, code] of [
      ["ae", "After Effects", "return app.version;"],
      ["ps", "Photoshop", "return app.version;"],
      ["ai", "Illustrator", "return app.version;"],
      ["id", "InDesign", "return app.version;"],
    ]) {
      if (!installed[key] || !(await isAppRunning(key, procs))) continue;
      try {
        const v = await runJSX(key, code, 20000);
        add("ok", `${label} live`, `script round trip OK (version ${v})`);
      } catch (e) {
        add("fail", `${label} live`, String(e.message).split("\n")[0]);
      }
    }
  }

  return checks;
}

export async function doctor(flags) {
  const checks = await collectChecks(flags);
  if (flags.json) console.log(JSON.stringify({ version: PKG.version, platform: process.platform, checks }, null, 2));
  else {
    const tag = { ok: "[ OK ]", warn: "[WARN]", fail: "[FAIL]", info: "[ -- ]" };
    for (const c of checks) {
      console.log(`${tag[c.status]} ${c.area}: ${c.message}`);
      if (c.fix && c.status !== "ok") console.log(`         → ${c.fix}`);
    }
    const fails = checks.filter((c) => c.status === "fail").length;
    console.log(fails ? `\n${fails} problem(s) found.` : "\nNo problems found.");
    if (!flags.live) console.log(`Tip: with the apps open, run \`npx -y ${PKG.name} doctor --live\` for a real round trip.`);
  }
  return checks.some((c) => c.status === "fail") ? 1 : 0;
}
