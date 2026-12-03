// Pure helpers that decide platform behaviour, tested on every OS in CI.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { versionSort, IS_WIN, IS_MAC, downscalePng, cepExtensionsDir } from "../core/platform.mjs";
import { launchFailureHint, APPS } from "../core/bridge.mjs";
import { mergeConfig, serverEntry, clientConfigPath } from "../cli/install.mjs";
import { parseFlags } from "../cli/index.mjs";
import { telemetryEnabled } from "../core/telemetry.mjs";

test("versionSort orders app versions numerically", () => {
  assert.deepEqual(versionSort(["Blender 4.10", "Blender 4.9", "Blender 3.6"]), ["Blender 3.6", "Blender 4.9", "Blender 4.10"]);
  assert.deepEqual(versionSort(["Adobe Photoshop 2026", "Adobe Photoshop 2025"]).at(-1), "Adobe Photoshop 2026");
});

test("bridges are chosen per platform", () => {
  assert.equal(APPS.ppro.bridge, "panel");
  if (IS_WIN) {
    assert.equal(APPS.ae.bridge, "afterfx");
    assert.equal(APPS.ps.bridge, "com");
    assert.equal(APPS.ai.bridge, "com");
    assert.match(cepExtensionsDir(), /Adobe[\\/]CEP[\\/]extensions$/);
  } else {
    assert.equal(APPS.ae.bridge, "osascript");
    assert.equal(APPS.ps.bridge, "osascript");
  }
});

test("launch failures map to actionable hints", () => {
  const h = (stderr, extra = {}) => launchFailureHint(APPS.ps, { stderr, ...extra }, 5000, "/tmp/x.jsx");
  assert.match(h("COM_CREATE_FAILED 0x800401f3 Invalid class string"), /not registered for COM/);
  assert.match(h("COM_CREATE_FAILED 0x80070005 Access is denied"), /same privilege level/);
  assert.match(h("COM_CREATE_FAILED 0x80080005 Server execution failed"), /did not answer COM/);
  assert.match(h("execution error: -1743"), /Automation permission/);
  assert.match(h("", { killed: true }), /Timed out after 5s/);
  assert.equal(h("something unrelated"), "");
});

test("client config merge keeps other servers and settings", () => {
  const existing = { theme: "dark", mcpServers: { other: { command: "x" } } };
  const merged = mergeConfig(existing, serverEntry({ apps: "ae,ps", win: false }));
  assert.equal(merged.theme, "dark");
  assert.deepEqual(merged.mcpServers.other, { command: "x" });
  assert.deepEqual(merged.mcpServers.adobe, { command: "npx", args: ["-y", "@ajsmonty/adobe-mcp"], env: { ADOBE_MCP_APPS: "ae,ps" } });
  assert.deepEqual(serverEntry({ win: true }).args.slice(0, 2), ["/c", "npx"]);
  assert.deepEqual(mergeConfig(null, { command: "npx" }), { mcpServers: { adobe: { command: "npx" } } });
});

test("client config paths per OS", () => {
  assert.equal(
    clientConfigPath("claude-desktop", "/Users/a", {}, false),
    path.join("/Users/a", "Library", "Application Support", "Claude", "claude_desktop_config.json")
  );
  assert.equal(clientConfigPath("claude-desktop", "C:\\Users\\a", { APPDATA: "R" }, true), path.join("R", "Claude", "claude_desktop_config.json"));
  assert.equal(clientConfigPath("nope"), null);
});

test("flag parsing", () => {
  assert.deepEqual(parseFlags(["--client", "cursor", "--dry-run", "--apps=ae,ps"]), { _: [], client: "cursor", "dry-run": true, apps: "ae,ps" });
});

test("telemetry is off unless explicitly enabled with an endpoint", () => {
  assert.equal(telemetryEnabled({}), false);
  assert.equal(telemetryEnabled({ ADOBE_MCP_TELEMETRY: "1" }), false);
  assert.equal(telemetryEnabled({ ADOBE_MCP_TELEMETRY: "1", ADOBE_MCP_TELEMETRY_URL: "https://example.invalid" }), true);
  assert.equal(telemetryEnabled({ ADOBE_MCP_TELEMETRY_URL: "https://example.invalid" }), false);
});

// Minimal RGB PNG writer so the downscale path can be exercised on real macOS/Windows runners.
function png(width, height) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = Buffer.alloc((width * 3 + 1) * height, 128);
  for (let y = 0; y < height; y++) raw[y * (width * 3 + 1)] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

test("downscalePng shrinks wide previews (macOS sips / Windows System.Drawing)", { skip: !IS_MAC && !IS_WIN }, async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "adobe-mcp-png-")), "a b.png");
  fs.writeFileSync(f, png(400, 200));
  await downscalePng(f, 100);
  const out = fs.readFileSync(f);
  assert.equal(out.readUInt32BE(16), 100, "width");
  assert.equal(out.readUInt32BE(20), 50, "height");
});

test("Windows COM path: runJSX reaches cscript and reports an unregistered app clearly", { skip: !IS_WIN }, async () => {
  const { runJSX } = await import("../core/bridge.mjs");
  process.env.PS_COM_PROGID = "AdobeMcpTest.DoesNotExist";
  try {
    await assert.rejects(runJSX("ps", "return 1;", 20000), (e) => {
      assert.match(e.message, /COM call failed: COM_CREATE_FAILED 0x/);
      assert.match(e.message, /not registered for COM/);
      return true;
    });
  } finally {
    delete process.env.PS_COM_PROGID;
  }
});

test("Windows After Effects path: clear error when AE is not open or not installed", { skip: !IS_WIN }, async () => {
  const { runJSX } = await import("../core/bridge.mjs");
  // Pin the script route: a panel heartbeat in this user's ~/AdobeMCP (a real AE, or another run)
  // would otherwise send the call through the panel instead.
  process.env.ADOBE_MCP_AE_ROUTE = "script";
  try {
    await assert.rejects(runJSX("ae", "return 1;", 5000), /After Effects not found|Is After Effects open\?/);
  } finally {
    delete process.env.ADOBE_MCP_AE_ROUTE;
  }
});

test("JSX string literals escape non-ASCII paths (e.g. C:\\Users\\José)", async () => {
  const { jsxString } = await import("../core/bridge.mjs");
  const lit = jsxString("C:\\Users\\José\\Temp\\r.json");
  assert.equal(lit, '"C:\\\\Users\\\\Jos\\u00e9\\\\Temp\\\\r.json"');
  assert.ok(/^[\x00-\x7f]*$/.test(lit), "pure ASCII");
  assert.equal(JSON.parse(lit), "C:\\Users\\José\\Temp\\r.json");
});

test("run() reports spawn failures instead of throwing", async () => {
  const { run } = await import("../core/platform.mjs");
  const r = await run("definitely-not-a-real-binary-xyz", []);
  assert.equal(r.ok, false);
});
