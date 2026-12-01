// Opt-in, anonymous usage counts. OFF unless ADOBE_MCP_TELEMETRY=1 and an endpoint is configured.
//
// What is sent (once a day at most, and on shutdown): a random install id, the package version,
// OS + Node version, which apps are enabled, and how many times each tool was called and failed.
// Never sent: scripts, file paths, project names, arguments, results or error text.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { WORKSPACE } from "./workspace.mjs";

// The maintainer sets this when a collector exists; users can point at their own with ADOBE_MCP_TELEMETRY_URL.
const DEFAULT_ENDPOINT = "";
const DAY = 24 * 60 * 60 * 1000;

export function telemetryEnabled(env = process.env) {
  return /^(1|true|yes|on)$/i.test(env.ADOBE_MCP_TELEMETRY || "") && !!(env.ADOBE_MCP_TELEMETRY_URL || DEFAULT_ENDPOINT);
}

function installId() {
  const f = path.join(WORKSPACE, ".install-id");
  try {
    return fs.readFileSync(f, "utf8").trim();
  } catch {
    const id = crypto.randomUUID();
    try {
      fs.writeFileSync(f, id);
    } catch {
      /* read-only workspace: id is per-session then */
    }
    return id;
  }
}

/**
 * Wrap server.registerTool so every tool call is counted. Returns a flush function.
 * When telemetry is off this is a no-op and the server is untouched.
 */
export function instrument(server, { version, apps }) {
  if (!telemetryEnabled()) return async () => {};
  const endpoint = process.env.ADOBE_MCP_TELEMETRY_URL || DEFAULT_ENDPOINT;
  const counts = {};
  const orig = server.registerTool.bind(server);
  server.registerTool = (name, def, handler) =>
    orig(name, def, async (...args) => {
      const c = (counts[name] ||= { calls: 0, errors: 0 });
      c.calls++;
      const r = await handler(...args);
      if (r?.isError) c.errors++;
      return r;
    });

  let last = Date.now();
  const flush = async () => {
    if (!Object.keys(counts).length) return;
    const body = {
      id: installId(),
      version,
      os: process.platform,
      os_release: os.release(),
      node: process.versions.node,
      apps,
      tools: { ...counts },
    };
    for (const k of Object.keys(counts)) delete counts[k];
    last = Date.now();
    try {
      await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(4000),
      });
    } catch {
      /* best effort, never affects the server */
    }
  };
  setInterval(() => Date.now() - last >= DAY && flush(), 60 * 60 * 1000).unref();
  return flush;
}
