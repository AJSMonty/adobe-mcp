// The Barrows AE Bridge is a separate extension (its own installer, updates and code). adobe-mcp
// never loads or calls it; it only notices when it is installed, so Claude isn't handed two
// overlapping sets of basic After Effects tools. Set ADOBE_MCP_BARROWS=keep to show ours anyway.
import fs from "node:fs";
import path from "node:path";
import { cepExtensionsDir } from "./platform.mjs";

export const BARROWS_EXTENSION_ID = "com.barrows.ae-bridge";

/** Our After Effects tools that the Barrows bridge covers; hidden while it is installed. */
export const SUPERSEDED_BY_BARROWS = new Set(["ae_run_extendscript", "ae_get_state", "ae_save_frame", "ae_render_comp"]);

export function barrowsInstalled(env = process.env, extDir = cepExtensionsDir()) {
  if (/^(keep|ignore|off|0)$/i.test(env.ADOBE_MCP_BARROWS || "")) return false;
  return fs.existsSync(path.join(extDir, BARROWS_EXTENSION_ID, "CSXS", "manifest.xml"));
}
