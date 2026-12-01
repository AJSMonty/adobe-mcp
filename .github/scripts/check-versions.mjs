// Fails if any manifest disagrees with package.json (or with the pushed tag, when given).
import fs from "node:fs";
const read = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const want = read("package.json").version;
const tag = process.argv[2];
const found = {
  "package.json": want,
  "manifest.json": read("manifest.json").version,
  "server.json": read("server.json").version,
  "server.json packages[0]": read("server.json").packages[0].version,
  ".claude-plugin/plugin.json": read(".claude-plugin/plugin.json").version,
  ".claude-plugin/marketplace.json": read(".claude-plugin/marketplace.json").plugins[0].version,
};
if (tag) found[`tag ${tag}`] = tag.replace(/^v/, "");
const bad = Object.entries(found).filter(([, v]) => v !== want);
for (const [f, v] of Object.entries(found)) console.log(`${v === want ? "ok " : "BAD"} ${f}: ${v}`);
if (bad.length) {
  console.error(`\nVersion mismatch: expected ${want} everywhere.`);
  process.exit(1);
}
