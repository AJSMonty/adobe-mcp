// `install` / `uninstall`: set up the Premiere CEP panel and (optionally) an MCP client config.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { IS_WIN, IS_MAC, PLATFORM_LABEL, cepExtensionsDir, CSXS_VERSIONS, run, findAdobeInstallDirs } from "../core/platform.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PANEL_SRC = path.join(ROOT, "cep", "mcp-bridge");
export const PANEL_ID = "com.ajsmonty.adobemcp";
const PKG_NAME = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).name;

export const panelDest = () => path.join(cepExtensionsDir(), PANEL_ID);

/** Where each client keeps its MCP config on this OS. */
export function clientConfigPath(client, home = os.homedir(), env = process.env, win = IS_WIN) {
  const appData = env.APPDATA || path.join(home, "AppData", "Roaming");
  switch (client) {
    case "claude-desktop":
      return win
        ? path.join(appData, "Claude", "claude_desktop_config.json")
        : path.join(home, "Library", "Application Support", "Claude", "claude_desktop_config.json");
    case "cursor":
      return path.join(home, ".cursor", "mcp.json");
    case "windsurf":
      return path.join(home, ".codeium", "windsurf", "mcp_config.json");
    default:
      return null;
  }
}

/** The server entry for an MCP config. Windows GUI hosts cannot spawn npx.cmd directly, so go through cmd /c. */
export function serverEntry({ apps, win = IS_WIN } = {}) {
  const entry = win
    ? { command: "cmd", args: ["/c", "npx", "-y", PKG_NAME] }
    : { command: "npx", args: ["-y", PKG_NAME] };
  if (apps) entry.env = { ADOBE_MCP_APPS: apps };
  return entry;
}

/** Merge our server into an existing config object without touching anything else. */
export function mergeConfig(existing, entry, name = "adobe") {
  const cfg = existing && typeof existing === "object" ? { ...existing } : {};
  cfg.mcpServers = { ...(cfg.mcpServers || {}), [name]: entry };
  return cfg;
}

// Output goes through `out` (console by default) so the MCP setup tools can collect it instead:
// writing to stdout inside the server would corrupt the protocol stream.
let out = console;
function log(dry, msg) {
  out.log(`${dry ? "[dry-run] " : ""}${msg}`);
}

async function installPanel(dry) {
  const dest = panelDest();
  log(dry, `Premiere panel → ${dest}`);
  if (!dry) {
    fs.rmSync(dest, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.cpSync(PANEL_SRC, dest, { recursive: true });
  }
  // Unsigned CEP panels only load with PlayerDebugMode=1 for the host's CSXS version.
  for (const v of CSXS_VERSIONS) {
    if (IS_MAC) {
      log(dry, `defaults write com.adobe.CSXS.${v} PlayerDebugMode 1`);
      if (!dry) await run("defaults", ["write", `com.adobe.CSXS.${v}`, "PlayerDebugMode", "1"]);
    } else if (IS_WIN) {
      log(dry, `reg add HKCU\\Software\\Adobe\\CSXS.${v} /v PlayerDebugMode /t REG_SZ /d 1 /f`);
      if (!dry)
        await run("reg", ["add", `HKCU\\Software\\Adobe\\CSXS.${v}`, "/v", "PlayerDebugMode", "/t", "REG_SZ", "/d", "1", "/f"]);
    }
  }
}

async function installClient(client, apps, dry) {
  if (client === "claude-code") {
    const args = ["mcp", "add", "--scope", "user"];
    if (apps) args.push("--env", `ADOBE_MCP_APPS=${apps}`);
    args.push("adobe", "--", ...(IS_WIN ? ["cmd", "/c"] : []), "npx", "-y", PKG_NAME);
    log(dry, `claude ${args.join(" ")}`);
    if (dry) return true;
    // `claude` resolves claude.exe (native installer). An npm install is claude.cmd, which execFile
    // cannot start without a shell (Node CVE-2024-27980), so fall back to cmd.exe on Windows.
    let r = await run("claude", args, { timeout: 30000 });
    if (!r.ok && IS_WIN && (r.code === "ENOENT" || r.code === "EINVAL"))
      r = await run("cmd.exe", ["/d", "/s", "/c", "claude", ...args], { timeout: 30000 });
    if (!r.ok) {
      out.error(`  could not run the claude CLI (${(r.stderr || r.err?.message || "").trim()}). Run the command above yourself.`);
      return false;
    }
    return true;
  }
  const file = clientConfigPath(client);
  if (!file) {
    out.error(`Unknown client "${client}". Use claude-desktop, cursor, windsurf or claude-code.`);
    return false;
  }
  let existing = {};
  if (fs.existsSync(file)) {
    try {
      existing = JSON.parse(fs.readFileSync(file, "utf8") || "{}");
    } catch (e) {
      out.error(`  ${file} is not valid JSON (${e.message}); not touching it. Fix it, or add the entry by hand.`);
      return false;
    }
  }
  const merged = mergeConfig(existing, serverEntry({ apps }));
  log(dry, `${client} config → ${file} (adds mcpServers.adobe)`);
  if (!dry) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.bak`);
    fs.writeFileSync(file, JSON.stringify(merged, null, 2) + "\n");
  }
  out.log(`  Restart ${client} to load it.`);
  return true;
}

/** Install the panel (and optionally a client config). `sink` collects output instead of the console. */
export async function install(flags, sink = console) {
  out = sink;
  const dry = !!flags["dry-run"];
  if (!IS_MAC && !IS_WIN) {
    out.error(`Adobe apps run on macOS and Windows only; this is ${PLATFORM_LABEL}.`);
    return 1;
  }
  let ok = true;
  // The panel serves Premiere Pro and After Effects.
  const hosts = ["Premiere Pro", "After Effects"].filter((n) => findAdobeInstallDirs(new RegExp("^Adobe " + n, "i")).length);
  if (flags["no-panel"]) {
    // skipped on request
  } else if (!hosts.length && !flags.panel) {
    out.log("Neither Premiere Pro nor After Effects was found, so the MCP Bridge panel was not installed (use --panel to install it anyway).");
  } else {
    await installPanel(dry);
    out.log(`  Restart ${hosts.join(" and ") || "Premiere Pro / After Effects"}: the bridge then starts by itself (or open Window → Extensions → MCP Bridge).`);
  }
  if (flags.client) ok = (await installClient(String(flags.client), flags.apps ? String(flags.apps) : null, dry)) && ok;
  out.log(`\nNext: npx -y ${PKG_NAME} doctor`);
  return ok ? 0 : 1;
}

export async function uninstall(flags, sink = console) {
  out = sink;
  const dest = panelDest();
  log(!!flags["dry-run"], `remove ${dest}`);
  if (!flags["dry-run"]) fs.rmSync(dest, { recursive: true, force: true });
  return 0;
}
