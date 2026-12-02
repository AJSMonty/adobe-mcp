// Not a test file on its own (it lives outside test/ so `node --test` doesn't run it with the real
// home folder): test/panel.test.mjs starts it in a child process with a temporary HOME.
// Runs the real CEP panel (cep/mcp-bridge/main.js) against a fake host that evaluates the real
// ExtendScript harness in a Node vm, then drives it through core/bridge.mjs. Start it with HOME
// (and USERPROFILE) pointing at a temp folder: the panel and the bridge both use ~/AdobeMCP.
// argv[2] = host app name (AEFT or PPRO), argv[3] = bridge app key (ae or ppro).
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [hostApp, appKey] = [process.argv[2] || "AEFT", process.argv[3] || "ae"];
const undo = [];

// What ExtendScript's $.evalFile would do: run the file, return its last value.
function evalExtendScript(code) {
  const m = code.match(/^\$\.evalFile\(new File\('(.*)'\)\)$/s);
  if (!m) throw new Error("unexpected evalScript: " + code);
  const file = m[1].replace(/\\(.)/g, "$1");
  const src = fs.readFileSync(file, "utf8").replace(/^﻿/, "");
  const ctx = vm.createContext({
    app: { beginUndoGroup: (n) => undo.push("open:" + n), endUndoGroup: () => undo.push("close") },
    File: function () { throw new Error("panel route must not write files from ExtendScript"); },
  });
  return vm.runInContext(src, ctx);
}

const window = {
  __adobe_cep__: {
    getHostEnvironment: () => JSON.stringify({ appName: hostApp }),
    evalScript(code, cb) {
      setTimeout(() => {
        let r;
        try { r = evalExtendScript(code); } catch { r = "EvalScript error."; }
        cb(r);
      }, 5);
    },
  },
};
const timers = [];
const panel = vm.createContext({
  window, cep_node: { require },
  setInterval: (f, ms) => { const h = setInterval(f, ms); timers.push(h); return h; },
  setTimeout, JSON, String,
});
vm.runInContext(fs.readFileSync(path.join(ROOT, "cep", "mcp-bridge", "main.js"), "utf8"), panel);
vm.runInContext(fs.readFileSync(path.join(ROOT, "cep", "mcp-bridge", "main.js"), "utf8"), panel); // a second copy, like panel + background

await new Promise((r) => setTimeout(r, 1300)); // first heartbeat
const { runJSX, panelAlive } = await import(pathToFileURL(path.join(ROOT, "core", "bridge.mjs")).href);
const out = { alive: panelAlive(appKey) };
out.sum = await runJSX(appKey, "return 1 + 2;", 10000);
out.obj = await runJSX(appKey, "return { name: 'Café', list: [1, 2] };", 10000);
try { await runJSX(appKey, "return (;", 10000); } catch (e) { out.syntax = e.message.split("\n")[0]; }
try { await runJSX(appKey, "throw new Error('boom');", 10000); } catch (e) { out.thrown = e.message.split("\n")[0]; }
out.undo = undo;
out.leftovers = fs.readdirSync(path.join(process.env.HOME, "AdobeMCP", appKey === "ae" ? "ae-bridge" : "ppro-bridge")).filter((f) => f !== "heartbeat");
timers.forEach(clearInterval);
console.log(JSON.stringify(out));
process.exit(0);
