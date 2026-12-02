// Helpers ported with the production tool set: CSV parsing, names, literals, presets, Animate runner.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseCsv, loadRows, safeName, lit, esPath, walk } from "../core/helpers.mjs";
import { IS_WIN } from "../core/platform.mjs";

test("parseCsv handles quotes, escaped quotes, CRLF, BOM and blank lines", () => {
  const rows = parseCsv('\uFEFFname,price,note\r\n"Apple, red",1.20,"say ""hi"""\r\n\r\nPear,0.80,\n');
  assert.deepEqual(rows, [
    { name: "Apple, red", price: "1.20", note: 'say "hi"' },
    { name: "Pear", price: "0.80", note: "" },
  ]);
});

test("parseCsv detects tab-separated files", () => {
  assert.deepEqual(parseCsv("a\tb\n1\t2\n"), [{ a: "1", b: "2" }]);
});

test("loadRows prefers inline rows, then a CSV file, else explains", () => {
  assert.deepEqual(loadRows({ rows: [{ a: 1 }] }), [{ a: 1 }]);
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "adobe-mcp-csv-")), "rows.csv");
  fs.writeFileSync(f, "x,y\n1,2\n");
  assert.deepEqual(loadRows({ csv_path: f }), [{ x: "1", y: "2" }]);
  assert.throws(() => loadRows({}), /rows .* or csv_path/);
});

test("safeName strips characters that break file names on Windows and macOS", () => {
  assert.equal(safeName('Store: "North" / 2026?'), "Store_ _North_ _ 2026_");
  assert.equal(safeName("   "), "item");
  assert.equal(safeName("", "fallback"), "fallback");
});

test("lit and esPath produce safe ExtendScript", () => {
  assert.equal(lit("it's \"x\"\u2028"), '"it\'s \\"x\\"\\u2028"');
  assert.equal(lit(undefined), "null");
  assert.equal(esPath("C:\\Users\\a\\b.psd"), "C:/Users/a/b.psd");
});

test("walk skips dot-folders and respects the filter", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "adobe-mcp-walk-"));
  fs.mkdirSync(path.join(root, "a", ".hidden"), { recursive: true });
  fs.writeFileSync(path.join(root, "a", "one.epr"), "");
  fs.writeFileSync(path.join(root, "a", "two.txt"), "");
  fs.writeFileSync(path.join(root, "a", ".hidden", "three.epr"), "");
  assert.deepEqual(walk(root, { filter: (f) => f.endsWith(".epr") }).map((f) => path.basename(f)), ["one.epr"]);
});

test("Animate runner explains when Animate is missing", async () => {
  const { runJSFL, animateLocation } = await import("../core/helpers.mjs");
  if (animateLocation()) return; // a real install: nothing to assert without running it
  await assert.rejects(runJSFL("return 1;", 2000), /Could not find|needs macOS or Windows/);
});

test("Windows InDesign path: COM DoScript mode reports an unregistered app clearly", { skip: !IS_WIN }, async () => {
  const { runJSX } = await import("../core/bridge.mjs");
  process.env.ID_COM_PROGID = "AdobeMcpTest.NoInDesign";
  try {
    await assert.rejects(runJSX("id", "return 1;", 20000), (e) => {
      assert.match(e.message, /COM_CREATE_FAILED 0x/);
      assert.match(e.message, /InDesign is not registered for COM.*ID_COM_PROGID/s);
      return true;
    });
  } finally {
    delete process.env.ID_COM_PROGID;
  }
});

test("release notes: newest sections first", async () => {
  const { latestNotes } = await import("../workflow/setup.mjs");
  const md = "# Changelog\n\n## 2.0.0\n- b\n\n## 1.0.0\n- a\n";
  assert.equal(latestNotes(md), "## 2.0.0\n- b");
  assert.equal(latestNotes(md, 5), "## 2.0.0\n- b\n\n## 1.0.0\n- a");
});
