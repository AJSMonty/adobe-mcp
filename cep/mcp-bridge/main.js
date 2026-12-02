// adobe-mcp bridge panel for Premiere Pro and After Effects.
//
// Watches ~/AdobeMCP/<app>-bridge (ppro-bridge or ae-bridge; a fixed location because the panel
// cannot read the MCP server's environment) for cmd_*.json files: {jsx: "<script path>", result:
// "<result path>"}. It evalFiles the script in the app's ExtendScript engine and writes the string
// the harness returns to the result path, so the app itself never needs file-write permission. A
// heartbeat file tells the server the panel is alive.
//
// The visible panel and the invisible background copy both run this file; each command is claimed
// with an atomic rename first, so it runs exactly once.
(function () {
  var nodeRequire = (typeof cep_node !== "undefined" && cep_node.require) ? cep_node.require : (typeof require !== "undefined" ? require : null);
  var el = function (id) { return (typeof document !== "undefined" && document.getElementById(id)) || { set textContent(v) {}, set className(v) {} }; };
  var statusEl = el("status"), countEl = el("count"), lastEl = el("last");
  if (!nodeRequire) { statusEl.textContent = "Node disabled — check --enable-nodejs"; return; }

  var fs = nodeRequire("fs");
  var pathMod = nodeRequire("path");
  var os = nodeRequire("os");

  var host = "PPRO";
  try { host = JSON.parse(window.__adobe_cep__.getHostEnvironment()).appName || host; } catch (e) {}
  var DIRS = { PPRO: "ppro-bridge", AEFT: "ae-bridge" };
  var BRIDGE = pathMod.join(os.homedir(), "AdobeMCP", DIRS[host] || (String(host).toLowerCase() + "-bridge"));
  try { fs.mkdirSync(BRIDGE, { recursive: true }); } catch (e) {}

  var count = 0;
  statusEl.textContent = "listening: " + BRIDGE;
  statusEl.className = "ok";

  function writeResult(path, text) {
    if (!path) return;
    try {
      if (fs.existsSync(path) && fs.readFileSync(path, "utf8").length) return; // already reported
      fs.writeFileSync(path + ".tmp", text, "utf8");
      fs.renameSync(path + ".tmp", path); // the server never sees a half-written result
    } catch (e) {}
  }
  function fail(path, msg) { writeResult(path, JSON.stringify({ ok: false, error: msg, line: 0 })); }

  setInterval(function heartbeat() {
    try { fs.writeFileSync(pathMod.join(BRIDGE, "heartbeat"), String(Date.now())); } catch (e) {}
  }, 1000);

  setInterval(function poll() {
    var entries;
    try { entries = fs.readdirSync(BRIDGE); } catch (e) { return; }
    for (var i = 0; i < entries.length; i++) {
      var name = entries[i];
      if (name.indexOf("cmd_") !== 0 || !/\.json$/.test(name)) continue;
      var full = pathMod.join(BRIDGE, name), mine = full + ".run";
      try { fs.renameSync(full, mine); } catch (e) { continue; } // the other copy took it
      var cmd = null;
      try { cmd = JSON.parse(fs.readFileSync(mine, "utf8")); } catch (e) {}
      try { fs.unlinkSync(mine); } catch (e) {}
      if (!cmd || !cmd.jsx) continue;
      count++;
      countEl.textContent = String(count);
      lastEl.textContent = "last: " + String(cmd.jsx).split(/[\\/]/).pop();
      (function (cmd) {
        var esc = String(cmd.jsx).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
        window.__adobe_cep__.evalScript("$.evalFile(new File('" + esc + "'))", function (r) {
          if (r === "EvalScript error.") {
            lastEl.textContent = "last: script error";
            lastEl.className = "err";
            fail(cmd.result, "The script could not run in " + host + " (a syntax error, or an error outside the harness).");
          } else if (typeof r === "string" && r.charAt(0) === "{") {
            writeResult(cmd.result, r);
          } else {
            // Older harnesses write their own result file; give them a moment before reporting.
            setTimeout(function () { fail(cmd.result, "No result came back from " + host + " (got: " + String(r).slice(0, 200) + ")."); }, 1500);
          }
        });
      })(cmd);
    }
  }, 200);
})();
