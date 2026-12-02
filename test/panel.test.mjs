// End-to-end panel route: the real panel script and the real harness, with a simulated host.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function simulate(hostApp, appKey) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "adobe-mcp-panel-"));
  const out = execFileSync(process.execPath, [path.join(ROOT, "test", "fixtures", "panel-sim.mjs"), hostApp, appKey], {
    encoding: "utf8",
    env: { ...process.env, HOME: home, USERPROFILE: home, ADOBE_MCP_WORKSPACE: path.join(home, "ws") },
    timeout: 60000,
  });
  return JSON.parse(out.trim().split("\n").pop());
}

test("After Effects runs through the panel: results, errors, undo group, run-once", () => {
  const r = simulate("AEFT", "ae");
  assert.equal(r.alive, true);
  assert.equal(r.sum, 3);
  assert.deepEqual(r.obj, { name: "Café", list: [1, 2] });
  assert.match(r.syntax, /could not run in AEFT/);
  assert.match(r.thrown, /ExtendScript error .*boom/);
  // Four scripts, each undo-grouped once even though two panel copies were polling.
  assert.equal(r.undo.filter((u) => u.startsWith("open")).length, 3, JSON.stringify(r.undo)); // the syntax error never ran
  assert.deepEqual(r.leftovers, []);
});

test("Premiere runs through the same panel script", () => {
  const r = simulate("PPRO", "ppro");
  assert.equal(r.sum, 3);
  assert.match(r.syntax, /could not run in PPRO/);
  assert.deepEqual(r.undo, []); // Premiere scripts aren't undo-grouped
});
