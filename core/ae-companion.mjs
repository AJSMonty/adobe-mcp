// Optional: a separate After Effects bridge extension can take over our basic AE tools. Name its CEP
// extension id in ADOBE_MCP_AE_COMPANION (e.g. "com.example.ae-bridge"); when that extension is
// installed, the four basic AE tools it covers are hidden so Claude isn't handed two overlapping sets.
// adobe-mcp never loads or calls the other extension; it only checks whether it is installed.
import fs from "node:fs";
import path from "node:path";
import { cepExtensionsDir } from "./platform.mjs";

/** Our After Effects tools that a companion bridge covers; hidden while it is installed. */
export const SUPERSEDED_BY_COMPANION = new Set(["ae_run_extendscript", "ae_get_state", "ae_save_frame", "ae_render_comp"]);

/** The configured companion extension id, or null. Only plain reverse-DNS ids are accepted. */
export function companionId(env = process.env) {
  const id = (env.ADOBE_MCP_AE_COMPANION || "").trim();
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(id) ? id : null;
}

export function companionInstalled(env = process.env, extDir = cepExtensionsDir()) {
  const id = companionId(env);
  return !!id && fs.existsSync(path.join(extDir, id, "CSXS", "manifest.xml"));
}
