// Animate adapter (JSFL, handed to Animate on the command line; result via file).
// Ported from the Barrows line of adobe-mcp (contributions by Derrin Byrne).
import { z } from "zod";
import path from "node:path";
import { runJSFL, lit, esPath } from "../core/helpers.mjs";

export function register(server, { text, errText, registerAsset }) {
  server.registerTool(
    "an_run_jsfl",
    {
      title: "Run JSFL in Adobe Animate",
      description:
        "Execute JSFL (Animate's JavaScript API) inside Animate and return the result. Runs as a function body: " +
        "end with `return <value>`. Key DOM: fl.getDocumentDOM(), doc.getTimeline(), timeline.layers[].frames[], " +
        "doc.library.items, doc.exportPNG / exportVideo / publish, FLfile for files (file:/// URIs — convert with " +
        "FLfile.platformPathToURI). Animate must be open.",
      inputSchema: {
        code: z.string(),
        timeout_seconds: z.number().optional().describe("Default 120."),
      },
    },
    async ({ code, timeout_seconds }) => {
      try {
        return text({ ok: true, result: (await runJSFL(code, (timeout_seconds ?? 120) * 1000)) ?? null });
      } catch (e) {
        return errText(e);
      }
    }
  );

  server.registerTool(
    "an_get_state",
    {
      title: "Inspect open Animate documents",
      description: "Lists open documents; for the current one: stage size, frame rate, document type, scenes, layers with frame counts, and library items.",
      inputSchema: {},
    },
    async () => {
      try {
        const code = `
var out = { documents: [], current: null };
for (var i = 0; i < fl.documents.length; i++) out.documents.push(fl.documents[i].name);
var d = fl.getDocumentDOM();
if (d) {
  var tl = d.getTimeline(), layers = [];
  for (var l = 0; l < tl.layers.length; l++) layers.push({ name: tl.layers[l].name, type: tl.layers[l].layerType, frames: tl.layers[l].frameCount });
  var lib = [];
  for (var k = 0; k < d.library.items.length && k < 300; k++) lib.push({ name: d.library.items[k].name, type: d.library.items[k].itemType });
  var scenes = []; for (var s = 0; s < d.timelines.length; s++) scenes.push(d.timelines[s].name);
  out.current = { name: d.name, path: d.pathURI || null, width: d.width, height: d.height, fps: d.frameRate,
    type: d.type || null, scenes: scenes, frames: tl.frameCount, layers: layers, library: lib };
}
return out;`;
        return text(await runJSFL(code, 120000));
      } catch (e) {
        return errText(e);
      }
    }
  );

  server.registerTool(
    "an_export",
    {
      title: "Export from Adobe Animate",
      description:
        "Export the current Animate document: 'png_sequence' (every frame), 'png_frame' (current frame), " +
        "'video' (MOV/MP4 via Animate's video export), or 'publish' (runs File → Publish with the document's " +
        "own publish settings, e.g. HTML5 Canvas).",
      inputSchema: {
        kind: z.enum(["png_sequence", "png_frame", "video", "publish"]),
        output_path: z.string().optional().describe("Required except for publish. For png_sequence give the first file name, e.g. .../frames/shot.png"),
        transparent: z.boolean().optional().describe("Video: transparent background where supported."),
      },
    },
    async ({ kind, output_path, transparent }) => {
      try {
        if (kind !== "publish" && !output_path) throw new Error("output_path is required.");
        const code = `
var d = fl.getDocumentDOM(); if (!d) throw new Error('No Animate document is open.');
var kind = ${lit(kind)}, p = ${lit(output_path ? esPath(output_path) : null)};
if (p) { var dir = p.substring(0, p.lastIndexOf('/')); FLfile.createFolder(FLfile.platformPathToURI(dir)); }
var uri = p ? FLfile.platformPathToURI(p) : null, ok;
if (kind === 'png_sequence') ok = d.exportPNG(uri, true, false);
else if (kind === 'png_frame') ok = d.exportPNG(uri, true, true);
else if (kind === 'video') ok = d.exportVideo(uri, false, ${lit(!!transparent)}, false, 0);
else { d.publish(); ok = true; }
return { document: d.name, kind: kind, output: p, ok: ok !== false };`;
        const r = await runJSFL(code, 1800000);
        if (output_path) registerAsset?.({ app: "an", kind: path.extname(output_path).slice(1) || kind, path: output_path, meta: { doc: r.document } });
        return text(r);
      } catch (e) {
        return errText(e);
      }
    }
  );
}
