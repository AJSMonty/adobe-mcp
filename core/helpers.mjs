// Shared helpers for the production tool set (ported from the Barrows/Derrin Byrne line of adobe-mcp,
// adapted to core/platform.mjs). CSV rows, safe names, ExtendScript literals, encoder presets,
// open-app detection and the Animate (JSFL) runner.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { IS_WIN, IS_MAC, adobeRoots, findAdobeInstallDirs, macAppName, runningProcesses, isAppRunning, run } from "./platform.mjs";

/** Embed a JS value in ExtendScript/JSFL source as a literal (JSON is a valid ES3 literal). */
export function lit(value) {
  return JSON.stringify(value ?? null).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

/** Forward-slash path for ExtendScript File() on every OS. */
export const esPath = (p) => String(p).replace(/\\/g, "/");

/** Minimal RFC-4180 CSV/TSV parser. Returns array of row objects keyed by header. */
export function parseCsv(textIn) {
  let textData = textIn.replace(/^\uFEFF/, "");
  const firstLine = textData.split(/\r?\n/, 1)[0] || "";
  const delim = (firstLine.match(/\t/g) || []).length > (firstLine.match(/,/g) || []).length ? "\t" : ",";
  const rows = [];
  let row = [], field = "", q = false;
  for (let i = 0; i < textData.length; i++) {
    const c = textData[i];
    if (q) {
      if (c === '"' && textData[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && textData[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((f) => f !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f !== "")) rows.push(row);
  if (!rows.length) return [];
  const header = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => Object.fromEntries(header.map((h, i) => [h, (r[i] ?? "").trim()])));
}

/** Rows from either an inline array or a CSV/TSV file path. */
export function loadRows({ rows, csv_path }) {
  if (Array.isArray(rows) && rows.length) return rows;
  if (csv_path) return parseCsv(fs.readFileSync(csv_path, "utf8"));
  throw new Error("Provide rows (array of objects) or csv_path.");
}

export function safeName(s, fallback = "item") {
  const out = String(s ?? "").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_").replace(/\s+/g, " ").trim().slice(0, 120);
  return out || fallback;
}

/** Walk a folder (depth-limited), return file paths. */
export function walk(dir, { maxDepth = 8, maxFiles = 50000, filter } = {}) {
  const out = [];
  const go = (d, depth) => {
    if (depth > maxDepth || out.length >= maxFiles) return;
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name.startsWith(".")) continue;
      const full = path.join(d, e.name);
      if (e.isDirectory()) go(full, depth + 1);
      else if (!filter || filter(full)) out.push(full);
      if (out.length >= maxFiles) return;
    }
  };
  go(dir, 0);
  return out;
}

/** Find Adobe encoder presets (.epr) by name or path. Searches app folders + user preset folders. */
export function findEprPresets(query) {
  if (query && /\.epr$/i.test(query) && fs.existsSync(query)) return [query];
  const roots = [];
  for (const root of adobeRoots()) {
    try {
      for (const d of fs.readdirSync(root)) if (/Premiere Pro|Media Encoder/i.test(d)) roots.push(path.join(root, d));
    } catch { /* ignore */ }
  }
  const docs = path.join(os.homedir(), "Documents", "Adobe");
  for (const sub of ["Adobe Media Encoder", "Premiere Pro"]) roots.push(path.join(docs, sub));
  const all = [];
  for (const r of roots) all.push(...walk(r, { maxDepth: 9, maxFiles: 20000, filter: (f) => /\.epr$/i.test(f) }));
  if (!query) return all;
  const q = query.toLowerCase().replace(/\.epr$/, "");
  const exact = all.filter((f) => path.basename(f, ".epr").toLowerCase() === q);
  return exact.length ? exact : all.filter((f) => path.basename(f).toLowerCase().includes(q));
}

export function resolvePreset(query, fallbackTest) {
  const found = findEprPresets(query);
  if (query && found.length) return found[0];
  if (query) {
    const names = [...new Set(findEprPresets().map((f) => path.basename(f, ".epr")))].slice(0, 60);
    throw new Error(`No encoder preset matching "${query}". Some available: ${names.join(", ") || "(none found — pass a full .epr path)"}`);
  }
  const fb = findEprPresets().find(fallbackTest || ((f) => /Match Source.*High bitrate/i.test(f)));
  if (!fb) throw new Error("No encoder preset found — pass preset (a name or full .epr path).");
  return fb;
}

/** Which Adobe apps are open right now ({ae: true, ps: false, ...}); all false if the process list can't be read. */
export async function runningApps() {
  const procs = await runningProcesses();
  const res = {};
  for (const k of ["ae", "ps", "ai", "id", "ppro", "an", "ame"]) res[k] = !!(await isAppRunning(k, procs));
  return res;
}

// ---------------------------------------------------------------------------
// Animate (JSFL). Animate has no AppleScript/COM entry point; it runs a .jsfl
// file handed to it on the command line, so results come back via a file.
// ---------------------------------------------------------------------------
const JSFL_HARNESS = `(function () {
  function __q(s) { s = String(s); var o = '"'; for (var i = 0; i < s.length; i++) { var c = s.charAt(i), n = s.charCodeAt(i);
    if (c == '"') o += '\\\\"'; else if (c == '\\\\') o += '\\\\\\\\'; else if (c == '\\n') o += '\\\\n'; else if (c == '\\r') o += '\\\\r';
    else if (c == '\\t') o += '\\\\t'; else if (n < 32) o += ' '; else o += c; } return o + '"'; }
  function __json(v, d) { d = d || 0; if (d > 8) return '"[max depth]"'; if (v === null || v === undefined) return 'null';
    var t = typeof v; if (t == 'number') return isFinite(v) ? String(v) : 'null'; if (t == 'boolean') return String(v);
    if (t == 'string') return __q(v); if (t == 'function') return '"[function]"';
    if (v instanceof Array) { var a = []; for (var i = 0; i < v.length; i++) a.push(__json(v[i], d + 1)); return '[' + a.join(',') + ']'; }
    var p = []; for (var k in v) { try { p.push(__q(k) + ':' + __json(v[k], d + 1)); } catch (e) {} } return '{' + p.join(',') + '}'; }
  var __out;
  try { var __r = (function () {
__USER_CODE__
  })(); __out = '{"ok":true,"result":' + __json(__r) + '}'; }
  catch (e) { __out = '{"ok":false,"error":' + __q(e) + ',"line":' + (Number(e.lineNumber) || 0) + '}'; }
  FLfile.write(FLfile.platformPathToURI(__RESULT_PATH__), __out);
})();
`;

/** Animate's launcher: Animate.exe on Windows, the .app bundle on macOS (null if not installed). */
export function animateLocation() {
  if (IS_WIN) {
    if (process.env.AN_EXE) return process.env.AN_EXE;
    for (const d of findAdobeInstallDirs(/^Adobe Animate/i).reverse()) {
      const exe = path.join(d, "Animate.exe");
      if (fs.existsSync(exe)) return exe;
    }
    return null;
  }
  if (!IS_MAC) return null;
  if (process.env.AN_APP_PATH) return process.env.AN_APP_PATH;
  const name = macAppName(/^Adobe Animate/i, null, "AN_APP_NAME");
  if (!name) return null;
  for (const p of [`/Applications/${name}/${name}.app`, `/Applications/${name}.app`]) if (fs.existsSync(p)) return p;
  return null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function runJSFL(userCode, timeoutMs = 120000) {
  const stamp = `${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  const resultPath = path.join(os.tmpdir(), `adobe_mcp_result_an_${stamp}.json`);
  const scriptPath = path.join(os.tmpdir(), `adobe_mcp_script_an_${stamp}.jsfl`);
  const loc = animateLocation();
  if (!loc)
    throw new Error(
      IS_WIN
        ? "Could not find Animate.exe under Program Files\\Adobe. Set AN_EXE to its full path."
        : IS_MAC
          ? "Could not find Adobe Animate in /Applications. Set AN_APP_PATH to the .app path."
          : "Adobe Animate needs macOS or Windows."
    );
  // UTF-8 BOM so Animate reads non-ASCII paths and text correctly; the result path is ASCII-escaped too.
  fs.writeFileSync(
    scriptPath,
    "\uFEFF" + JSFL_HARNESS.replace("__RESULT_PATH__", () => lit(resultPath).replace(/[\u007f-\uffff]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"))).replace("__USER_CODE__", () => userCode),
    "utf8"
  );
  const r = IS_WIN
    ? await run(loc, [scriptPath], { timeout: Math.min(timeoutMs, 60000) })
    : await run("open", ["-a", loc, scriptPath], { timeout: 30000 });
  if (!r.ok && !r.err?.killed) throw new Error(`Could not hand the script to Animate: ${(r.stderr || r.err?.message || "").trim()}`);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fs.existsSync(resultPath)) {
      const raw = fs.readFileSync(resultPath, "utf8");
      if (raw.length) {
        fs.rmSync(resultPath, { force: true });
        fs.rmSync(scriptPath, { force: true });
        const parsed = JSON.parse(raw);
        if (!parsed.ok) throw new Error(`JSFL error${parsed.line ? ` (line ${parsed.line})` : ""}: ${parsed.error}`);
        return parsed.result;
      }
    }
    await sleep(150);
  }
  throw new Error(`Animate did not return a result within ${timeoutMs / 1000}s. Is Animate open, with no dialog showing? Script kept: ${scriptPath}`);
}
