// adobe-mcp core bridge: routes ExtendScript to each app.
//   macOS   AE/PS/AI: osascript (AppleScript DoScript / do javascript).
//   Windows AE: AfterFX.exe -r <file.jsx> (no COM server); PS/AI: COM DoJavaScriptFile via cscript.
//   Both    Premiere: command-file handoff to the mcp-bridge CEP panel.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { logError, matchError, hintBlock } from "../knowledge/knowledge.mjs";
import { WORKSPACE } from "./workspace.mjs";
import {
  IS_WIN,
  IS_MAC,
  PLATFORM_LABEL,
  macAppName,
  aeExecutable,
  runningAeExecutable,
  COM_PROGIDS,
  isAppRunning,
  downscalePng as platformDownscale,
} from "./platform.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HARNESS = fs.readFileSync(path.join(__dirname, "harness.jsx"), "utf8");
const COM_RUNNER = path.join(__dirname, "win", "run_com.js");

export { WORKSPACE };
// The CEP panel cannot see ADOBE_MCP_WORKSPACE (it runs inside Premiere), so the command
// folder is always ~/AdobeMCP/ppro-bridge, wherever the asset workspace lives.
// The same holds for every app the panel serves: Premiere and After Effects each get their own folder.
export const PANEL_DIRS = {
  ppro: path.join(os.homedir(), "AdobeMCP", "ppro-bridge"),
  ae: path.join(os.homedir(), "AdobeMCP", "ae-bridge"),
};
export const PPRO_BRIDGE_DIR = PANEL_DIRS.ppro;
for (const d of Object.values(PANEL_DIRS)) fs.mkdirSync(d, { recursive: true });

// ---------------------------------------------------------------------------
// App registry
// ---------------------------------------------------------------------------

const AE_PREF_HINT =
  ' Enable AE Preferences → Scripting & Expressions → "Allow Scripts to Write Files and Access Network".';

export const APPS = {
  ae: {
    label: "After Effects",
    bridge: IS_WIN ? "afterfx" : "osascript",
    appName: () => macAppName(/^Adobe After Effects/i, "Adobe After Effects", "AE_APP_NAME"),
    osa: (app, jsxPath) =>
      `tell application "${app}" to DoScript "$.evalFile('${jsxPath}')"`,
    undoGroup: true,
    writePrefHint: AE_PREF_HINT,
  },
  ps: {
    label: "Photoshop",
    bridge: IS_WIN ? "com" : "osascript",
    appName: () => macAppName(/^Adobe Photoshop/i, "Adobe Photoshop 2026", "PS_APP_NAME"),
    progId: COM_PROGIDS.ps,
    osa: (app, jsxPath) =>
      `tell application "${app}" to do javascript "$.evalFile(new File('${jsxPath}'))"`,
    undoGroup: false,
    writePrefHint: "",
  },
  ai: {
    label: "Illustrator",
    bridge: IS_WIN ? "com" : "osascript",
    appName: () => macAppName(/^Adobe Illustrator/i, "Adobe Illustrator", "AI_APP_NAME"),
    progId: COM_PROGIDS.ai,
    osa: (app, jsxPath) =>
      `tell application "${app}" to do javascript "$.evalFile(new File('${jsxPath}'))"`,
    undoGroup: false,
    writePrefHint: "",
  },
  id: {
    label: "InDesign",
    bridge: IS_WIN ? "com" : "osascript",
    appName: () => macAppName(/^Adobe InDesign/i, "Adobe InDesign 2026", "ID_APP_NAME"),
    progId: COM_PROGIDS.id,
    comMode: "doscript",
    osa: (app, jsxPath) =>
      `tell application "${app}" to do script "$.evalFile(new File('${jsxPath}'))" language javascript`,
    undoGroup: false,
    writePrefHint: "",
  },
  ppro: {
    label: "Premiere Pro",
    bridge: "panel",
    appName: () => macAppName(/^Adobe Premiere Pro/i, "Adobe Premiere Pro 2026", "PPRO_APP_NAME"),
    undoGroup: false,
    writePrefHint: "",
  },
};

// ---------------------------------------------------------------------------
// Execution
// ---------------------------------------------------------------------------

function exec(cmd, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    execFile(
      cmd,
      args,
      { timeout: timeoutMs, killSignal: "SIGKILL", windowsHide: true },
      (err, stdout, stderr) => {
        if (err) {
          err.stderr = stderr;
          reject(err);
        } else resolve(stdout);
      }
    );
  });
}

const osascript = (script, timeoutMs) => exec("osascript", ["-e", script], timeoutMs);

/** Map a launcher failure to an actionable hint. Pure, so it is unit-tested on every OS. */
export function launchFailureHint(app, err, timeoutMs, scriptPath) {
  const msg = String(err.stderr || err.message || err);
  if (err.killed || /timed?.?out/i.test(msg))
    return ` Timed out after ${timeoutMs / 1000}s — ${app.label} may be showing a modal dialog, or raise timeout_seconds. Script kept: ${scriptPath}`;
  // macOS AppleScript errors
  if (/-600|isn.t running|can.t be found|-1728|-10810/i.test(msg))
    return ` Is ${app.label} open? (Looked for app "${app.appName()}"; override with env var.)`;
  if (/-1743|not authori[sz]ed/i.test(msg))
    return ` macOS blocked Automation permission for ${app.label} — approve in System Settings → Privacy & Security → Automation.`;
  // Windows COM errors (run_com.js prints COM_CREATE_FAILED / COM_CALL_FAILED 0x<hresult>)
  if (/COM_CREATE_FAILED/.test(msg) && /800401f3|800a01ad|80040154/i.test(msg))
    return ` ${app.label} is not registered for COM automation — is it installed? Run it once as a normal user, or set ${{ Photoshop: "PS", Illustrator: "AI", InDesign: "ID" }[app.label] || "PS"}_COM_PROGID (e.g. "Photoshop.Application.200").`;
  if (/COM_CREATE_FAILED/.test(msg) && /80080005|800706ba|80010001/i.test(msg))
    return ` ${app.label} did not answer COM — it may be starting up or showing a modal dialog. Try again once it is idle.`;
  if (/COM_CREATE_FAILED/.test(msg) && /80070005/i.test(msg))
    return ` Access denied: ${app.label} and this MCP client must run at the same privilege level (both normal, or both "Run as administrator").`;
  if (/ENOENT/.test(msg) && /cscript/i.test(msg))
    return " Windows Script Host (cscript.exe) is missing or disabled by policy; it is needed to reach Photoshop/Illustrator over COM.";
  return "";
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function writeHarnessed(appKey, userCode, resultPath, scriptPath) {
  const app = APPS[appKey];
  const undoOpen = app.undoGroup ? "app.beginUndoGroup('adobe-mcp');" : "";
  const undoClose = app.undoGroup ? "app.endUndoGroup();" : "";
  // resultPath null = panel route: the harness returns its JSON and the panel writes the file.
  const wrapped = HARNESS.replace(/__RESULT_PATH__/g, () => (resultPath === null ? "null" : jsxString(resultPath)))
    .replace(/__USER_CODE__/g, () => userCode)
    .replace(/__UNDO_OPEN__/g, () => undoOpen)
    .replace(/__UNDO_CLOSE__/g, () => undoClose);
  // Windows ExtendScript reads BOM-less files in the ANSI code page; the BOM keeps non-ASCII user code intact.
  fs.writeFileSync(scriptPath, (IS_WIN ? "\uFEFF" : "") + wrapped, "utf8");
}

/** JS string literal with non-ASCII escaped, so paths like C:\Users\José survive any file encoding. */
export function jsxString(str) {
  return JSON.stringify(String(str)).replace(/[\u007f-\uffff]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
}

async function awaitResultFile(resultPath, timeoutMs, failMsg) {
  const deadline = Date.now() + timeoutMs;
  let raw = null;
  while (Date.now() < deadline) {
    if (fs.existsSync(resultPath)) {
      raw = fs.readFileSync(resultPath, "utf8");
      if (raw.length) break;
    }
    await sleep(120);
  }
  if (raw === null) throw new Error(failMsg);
  fs.rmSync(resultPath, { force: true });
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`Could not parse result: ${raw.slice(0, 2000)}`);
  }
  if (!parsed.ok) throw new Error(`ExtendScript error (line ${parsed.line}): ${parsed.error}`);
  return parsed.result;
}

/** True when the MCP Bridge panel inside that app has written a heartbeat in the last 5 s. */
export function panelAlive(appKey) {
  const dir = PANEL_DIRS[appKey];
  if (!dir) return false;
  try {
    return Date.now() - Number(fs.readFileSync(path.join(dir, "heartbeat"), "utf8")) < 5000;
  } catch {
    return false;
  }
}
export const pproPanelAlive = () => panelAlive("ppro");

/** Run a harnessed script through the panel: write a command file, wait for the panel's result file. */
async function runViaPanel(app, appKey, userCode, stamp, resultPath, scriptPath, timeoutMs) {
  writeHarnessed(appKey, userCode, null, scriptPath);
  const cmdPath = path.join(PANEL_DIRS[appKey], `cmd_${stamp}.json`);
  fs.writeFileSync(cmdPath + ".tmp", JSON.stringify({ jsx: scriptPath, result: resultPath }), "utf8");
  fs.renameSync(cmdPath + ".tmp", cmdPath); // the panel never reads a half-written command
  try {
    const result = await awaitResultFile(
      resultPath,
      timeoutMs,
      `${app.label} panel accepted the command but no result appeared within ${timeoutMs / 1000}s. A modal dialog may be open. Script kept: ${scriptPath}`
    );
    fs.rmSync(scriptPath, { force: true });
    return result;
  } finally {
    fs.rmSync(cmdPath, { force: true }); // never picked up (panel closed mid-wait): don't run it later
  }
}

/**
 * Run ExtendScript inside the given app. Returns the JSON-decoded result.
 * On failure: logs the error to the workspace error log and appends any
 * matching knowledge-base lessons to the error message (the learning loop).
 */
export async function runJSX(appKey, userCode, timeoutMs = 120000) {
  try {
    return await runJSXInner(appKey, userCode, timeoutMs);
  } catch (e) {
    logError(appKey, userCode, e.message || e);
    const hints = matchError(appKey, e.message || String(e));
    if (hints.length) e.message = `${e.message}${hintBlock(hints)}`;
    throw e;
  }
}

async function runJSXInner(appKey, userCode, timeoutMs = 120000) {
  const app = APPS[appKey];
  if (!app) throw new Error(`Unknown app "${appKey}". Use: ${Object.keys(APPS).join(", ")}`);
  const stamp = `${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  const resultPath = path.join(os.tmpdir(), `adobe_mcp_result_${appKey}_${stamp}.json`);
  const scriptPath = path.join(os.tmpdir(), `adobe_mcp_script_${appKey}_${stamp}.jsx`);

  // After Effects: the panel route needs no scripting preference and no Automation prompt, so it
  // wins whenever the panel is running. ADOBE_MCP_AE_ROUTE=script forces the old route.
  if (appKey === "ae" && process.env.ADOBE_MCP_AE_ROUTE !== "script" && panelAlive("ae"))
    return runViaPanel(app, appKey, userCode, stamp, resultPath, scriptPath, timeoutMs);
  if (app.bridge === "panel") {
    if (!panelAlive(appKey))
      throw new Error(
        `${app.label}'s MCP Bridge panel is not running. It starts by itself when ${app.label} opens; if it doesn't, ` +
          "open Window → Extensions → MCP Bridge. Not in the menu? Run `npx @ajsmonty/adobe-mcp install` " +
          `(copies the panel and enables PlayerDebugMode), restart ${app.label}, then check with \`npx @ajsmonty/adobe-mcp doctor\`.`
      );
    return runViaPanel(app, appKey, userCode, stamp, resultPath, scriptPath, timeoutMs);
  }

  if (!IS_MAC && !IS_WIN)
    throw new Error(`Adobe apps need macOS or Windows; this server is running on ${PLATFORM_LABEL}. Blender and texture tools still work here.`);
  writeHarnessed(appKey, userCode, resultPath, scriptPath);

  if (app.bridge === "osascript" || app.bridge === "com") {
    try {
      if (app.bridge === "osascript") await osascript(app.osa(app.appName(), scriptPath), timeoutMs);
      else
        await exec("cscript.exe", ["//nologo", "//E:JScript", COM_RUNNER, app.progId(), scriptPath, ...(app.comMode ? [app.comMode] : [])], timeoutMs);
    } catch (err) {
      fs.rmSync(resultPath, { force: true });
      const msg = String(err.stderr || err.message || err).trim();
      throw new Error(`${app.bridge === "com" ? "COM" : "osascript"} call failed: ${msg}.${launchFailureHint(app, err, timeoutMs, scriptPath)}`);
    }
    const result = await awaitResultFile(
      resultPath,
      15000,
      `${app.label} ran the script but no result file appeared.${app.writePrefHint} Script kept: ${scriptPath}`
    );
    fs.rmSync(scriptPath, { force: true });
    return result;
  }

  if (app.bridge === "afterfx") {
    // AfterFX.exe -r hands the file to the running instance. Whether it returns at once or waits
    // for the script, the caller's timeout is measured on the result file, not the launcher.
    // Prefer the running instance's own AfterFX.exe: -r on a different installed version would
    // start a second After Effects.
    const exe = (await runningAeExecutable()) || aeExecutable();
    if (!exe)
      throw new Error(
        "After Effects not found under Program Files\\Adobe. Set AE_EXE to the full path of AfterFX.exe."
      );
    if ((await isAppRunning("ae")) === false)
      throw new Error(`Is After Effects open? Start it (with a project, even the empty default) and retry. (Would launch: ${exe})`);
    const started = Date.now();
    try {
      await exec(exe, ["-r", scriptPath], Math.min(timeoutMs, 30000));
    } catch (err) {
      // If AfterFX.exe -r waits for the script to finish, a long script outlives the launcher's
      // timeout: keep waiting for the result file instead of failing.
      if (!err.killed) {
        fs.rmSync(resultPath, { force: true });
        const msg = String(err.stderr || err.message || err).trim();
        throw new Error(`AfterFX.exe -r failed: ${msg}.${launchFailureHint(app, err, timeoutMs, scriptPath)}`);
      }
    }
    const result = await awaitResultFile(
      resultPath,
      Math.max(timeoutMs - (Date.now() - started), 15000),
      `After Effects accepted the script but no result file appeared within ${timeoutMs / 1000}s. A modal dialog may be open.${app.writePrefHint} Script kept: ${scriptPath}`
    );
    fs.rmSync(scriptPath, { force: true });
    return result;
  }

  throw new Error(`No route to ${app.label} (bridge "${app.bridge}").`);
}

// Shared by preview tools: downscale a PNG in place (sips on macOS, System.Drawing on Windows).
export const downscalePng = platformDownscale;
