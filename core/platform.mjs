// Platform layer: everything that differs between macOS and Windows lives here, so the
// bridges and the CLI share one answer to "where is the app?", "is it running?" and
// "where do CEP panels go?".
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const IS_WIN = process.platform === "win32";
export const IS_MAC = process.platform === "darwin";
export const PLATFORM_LABEL = IS_WIN ? "Windows" : IS_MAC ? "macOS" : process.platform;

/** Directories Adobe (and Blender) installers use on this OS. */
export function programRoots() {
  if (IS_MAC) return ["/Applications"];
  if (IS_WIN) {
    const roots = [process.env.ProgramFiles || "C:\\Program Files", process.env["ProgramFiles(x86)"]];
    return [...new Set(roots.filter(Boolean))];
  }
  return [];
}

export function adobeRoots() {
  if (IS_MAC) return ["/Applications"];
  return programRoots().map((r) => path.join(r, "Adobe"));
}

function listDir(dir) {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
}

/** Version-aware sort: "Adobe Photoshop 2026" after "Adobe Photoshop 2025", "Blender 4.10" after "Blender 4.9". */
export function versionSort(names) {
  return [...names].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));
}

/** Install directories matching `pattern` under the Adobe roots, newest last. */
export function findAdobeInstallDirs(pattern) {
  const out = [];
  for (const root of adobeRoots())
    for (const e of listDir(root)) if (pattern.test(e)) out.push(path.join(root, e));
  return versionSort(out);
}

/**
 * macOS application name ("Adobe After Effects 2026") for AppleScript `tell application`.
 * Handles both bare bundles (/Applications/Foo.app) and folders that contain one.
 */
export function macAppName(dirPattern, fallback, envVar) {
  if (process.env[envVar]) return process.env[envVar];
  const dirs = versionSort(listDir("/Applications").filter((e) => dirPattern.test(e)));
  if (!dirs.length) return fallback;
  const dir = dirs[dirs.length - 1];
  if (dir.endsWith(".app")) return dir.replace(/\.app$/, "");
  const inner = listDir(path.join("/Applications", dir)).find((f) => f.endsWith(".app"));
  return inner ? inner.replace(/\.app$/, "") : dir;
}

/** Windows: newest AfterFX.exe (override with AE_EXE). */
export function aeExecutable() {
  if (process.env.AE_EXE) return process.env.AE_EXE;
  const dirs = findAdobeInstallDirs(/^Adobe After Effects/i).reverse();
  for (const d of dirs) {
    const exe = path.join(d, "Support Files", "AfterFX.exe");
    if (fs.existsSync(exe)) return exe;
  }
  return null;
}

/** Windows COM ProgIDs. The unversioned ID binds to the newest registered version. */
export const COM_PROGIDS = {
  ps: () => process.env.PS_COM_PROGID || "Photoshop.Application",
  ai: () => process.env.AI_COM_PROGID || "Illustrator.Application",
  id: () => process.env.ID_COM_PROGID || "InDesign.Application",
};

/** Per-user CEP extensions folder (no admin rights needed). */
export function cepExtensionsDir() {
  if (IS_WIN) return path.join(process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"), "Adobe", "CEP", "extensions");
  return path.join(os.homedir(), "Library", "Application Support", "Adobe", "CEP", "extensions");
}

/** CSXS versions we set PlayerDebugMode for (Premiere 2020 → current). */
export const CSXS_VERSIONS = [9, 10, 11, 12];

/** execFile that never throws: synchronous spawn errors (e.g. EINVAL for .cmd files) resolve as { ok: false }. */
export function run(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    try {
      execFile(cmd, args, { timeout: 15000, windowsHide: true, ...opts }, (err, stdout, stderr) =>
        resolve({ ok: !err, code: err?.code, stdout: String(stdout || ""), stderr: String(stderr || ""), err })
      );
    } catch (err) {
      resolve({ ok: false, code: err.code, stdout: "", stderr: String(err.message || err), err });
    }
  });
}

/** Names of running processes, lower-cased; null when the process list could not be read. */
export async function runningProcesses() {
  if (IS_WIN) {
    const r = await run("tasklist", ["/fo", "csv", "/nh"]);
    if (!r.ok) return null;
    return r.stdout
      .split(/\r?\n/)
      .map((l) => (l.match(/^"([^"]+)"/) || [])[1])
      .filter(Boolean)
      .map((s) => s.toLowerCase());
  }
  const r = await run("ps", ["-axo", "comm="]);
  if (!r.ok) return null;
  return r.stdout
    .split("\n")
    .map((l) => path.basename(l.trim()).toLowerCase())
    .filter(Boolean);
}

/** Process-name prefixes per app, used by "is it running?" checks. */
export const PROCESS_NAMES = {
  ae: IS_WIN ? ["afterfx.exe"] : ["after effects"],
  ps: IS_WIN ? ["photoshop.exe"] : ["adobe photoshop"],
  ai: IS_WIN ? ["illustrator.exe"] : ["adobe illustrator"],
  ppro: IS_WIN ? ["adobe premiere pro.exe"] : ["adobe premiere pro"],
  ch: IS_WIN ? ["character animator.exe"] : ["character animator"],
  blender: IS_WIN ? ["blender.exe"] : ["blender"],
  substance: IS_WIN ? ["adobe substance 3d painter.exe"] : ["adobe substance 3d painter"],
  id: IS_WIN ? ["indesign.exe"] : ["adobe indesign"],
  an: IS_WIN ? ["animate.exe"] : ["adobe animate"],
  ame: IS_WIN ? ["adobe media encoder.exe"] : ["adobe media encoder"],
};

/** true / false, or null when the process list is unavailable (callers must not block on null). */
export async function isAppRunning(appKey, procs) {
  const list = procs === undefined ? await runningProcesses() : procs;
  if (!list) return null;
  return list.some((p) => PROCESS_NAMES[appKey].some((n) => p.includes(n)));
}

/** Windows: full path of the After Effects instance that is running now (so -r reaches it, not a newer install). */
export async function runningAeExecutable() {
  if (!IS_WIN) return null;
  const r = await run("powershell.exe", [
    "-NoProfile",
    "-NonInteractive",
    "-Command",
    "(Get-Process -Name AfterFX -ErrorAction SilentlyContinue | Select-Object -First 1).Path",
  ]);
  const p = r.ok ? r.stdout.trim() : "";
  return p && fs.existsSync(p) ? p : null;
}

/**
 * Downscale a PNG in place so its width is at most maxWidth.
 * macOS: sips. Windows: System.Drawing via Windows PowerShell (paths passed through
 * env vars, never interpolated into the script). Elsewhere: no-op.
 */
export async function downscalePng(pngPath, maxWidth) {
  if (IS_MAC) {
    await run("sips", ["-Z", String(maxWidth), pngPath], { timeout: 30000 });
    return;
  }
  if (IS_WIN) {
    const ps = [
      "Add-Type -AssemblyName System.Drawing",
      "$p = $env:ADOBE_MCP_PNG; $max = [int]$env:ADOBE_MCP_MAXW",
      "$src = [System.Drawing.Image]::FromFile($p)",
      "if ($src.Width -le $max) { $src.Dispose(); exit 0 }",
      "$w = $max; $h = [int][Math]::Round($src.Height * $max / $src.Width)",
      "$bmp = New-Object System.Drawing.Bitmap $w, $h",
      "$g = [System.Drawing.Graphics]::FromImage($bmp)",
      "$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic",
      "$g.DrawImage($src, 0, 0, $w, $h); $g.Dispose(); $src.Dispose()",
      "$bmp.Save($p, [System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()",
    ].join("; ");
    await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", ps], {
      timeout: 30000,
      env: { ...process.env, ADOBE_MCP_PNG: pngPath, ADOBE_MCP_MAXW: String(maxWidth) },
    });
  }
}

/** How to start Substance 3D Painter with remote scripting on this OS. */
export function substanceLaunchHint() {
  if (IS_WIN)
    return '"C:\\Program Files\\Adobe\\Adobe Substance 3D Painter\\Adobe Substance 3D Painter.exe" --enable-remote-scripting';
  return 'open -a "Adobe Substance 3D Painter" --args --enable-remote-scripting';
}

/** Blender executable candidates for this OS, newest first. */
export function blenderCandidates() {
  const out = [];
  if (IS_MAC) {
    out.push("/Applications/Blender.app/Contents/MacOS/Blender");
    for (const e of versionSort(listDir("/Applications").filter((d) => /^Blender.*\.app$/i.test(d))).reverse())
      out.push(path.join("/Applications", e, "Contents/MacOS/Blender"));
  } else if (IS_WIN) {
    for (const root of programRoots()) {
      const foundation = path.join(root, "Blender Foundation");
      for (const e of versionSort(listDir(foundation).filter((d) => /^Blender/i.test(d))).reverse())
        out.push(path.join(foundation, e, "blender.exe"));
    }
    // Steam / Microsoft Store installs land elsewhere: BLENDER_PATH covers those.
  }
  return out;
}
