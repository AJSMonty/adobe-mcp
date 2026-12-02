// Photoshop (registerPS): mockup smart-object replacement, batch resize/export.
// Illustrator (registerAI): data merge from a spreadsheet, recolour to a palette.
// Ported from the Barrows line of adobe-mcp (contributions by Derrin Byrne).
// Illustrator: spreadsheet-driven merges, recolour to a brand palette.
import { z } from "zod";
import fs from "node:fs";
import path from "node:path";
import { runJSX } from "../core/bridge.mjs";
import { lit, esPath, loadRows, safeName } from "../core/helpers.mjs";

const PS_LIB = `
function findLayer(container, name) {
  for (var i = 0; i < container.layers.length; i++) {
    var L = container.layers[i];
    if (L.name === name) return L;
    if (L.typename === 'LayerSet') { var r = findLayer(L, name); if (r) return r; }
  }
  return null;
}
function smartNames(container, out) {
  out = out || [];
  for (var i = 0; i < container.layers.length; i++) { var L = container.layers[i];
    if (L.typename === 'LayerSet') smartNames(L, out); else if (L.kind == LayerKind.SMARTOBJECT) out.push(L.name); }
  return out;
}
function replaceSO(doc, layer, filePath) {
  doc.activeLayer = layer;
  var d = new ActionDescriptor();
  d.putPath(charIDToTypeID('null'), new File(filePath));
  executeAction(stringIDToTypeID('placedLayerReplaceContents'), d, DialogModes.NO);
}
function saveOut(doc, outPath, quality) {
  var f = new File(outPath), ext = outPath.split('.').pop().toLowerCase();
  new Folder(f.parent.fsName).create();
  if (ext === 'png') { var o = new PNGSaveOptions(); o.compression = 6; doc.saveAs(f, o, true, Extension.LOWERCASE); }
  else if (ext === 'jpg' || ext === 'jpeg') { var j = new JPEGSaveOptions(); j.quality = quality || 10; j.embedColorProfile = true;
    var dup = doc.duplicate(); dup.flatten(); if (dup.mode != DocumentMode.RGB) dup.changeMode(ChangeMode.RGB);
    dup.saveAs(f, j, true, Extension.LOWERCASE); dup.close(SaveOptions.DONOTSAVECHANGES); }
  else if (ext === 'psd') { doc.saveAs(f, new PhotoshopSaveOptions(), true, Extension.LOWERCASE); }
  else if (ext === 'tif' || ext === 'tiff') { doc.saveAs(f, new TiffSaveOptions(), true, Extension.LOWERCASE); }
  else throw new Error('Unsupported output format: ' + ext);
  return f.fsName;
}
`;

const AI_LIB = `
function hexToRGB(h) { h = h.replace('#', ''); if (h.length === 3) h = h.charAt(0)+h.charAt(0)+h.charAt(1)+h.charAt(1)+h.charAt(2)+h.charAt(2);
  return [parseInt(h.substr(0, 2), 16), parseInt(h.substr(2, 2), 16), parseInt(h.substr(4, 2), 16)]; }
function toRGB(c) {
  if (!c) return null;
  if (c.typename === 'RGBColor') return [c.red, c.green, c.blue];
  if (c.typename === 'CMYKColor') { var k = c.black / 100; return [255 * (1 - c.cyan / 100) * (1 - k), 255 * (1 - c.magenta / 100) * (1 - k), 255 * (1 - c.yellow / 100) * (1 - k)]; }
  if (c.typename === 'GrayColor') { var g = 255 * (1 - c.gray / 100); return [g, g, g]; }
  if (c.typename === 'SpotColor') return toRGB(c.spot.color);
  return null;
}
function hex(rgb) { var s = '#'; for (var i = 0; i < 3; i++) { var v = Math.round(rgb[i]).toString(16); s += (v.length < 2 ? '0' : '') + v; } return s.toUpperCase(); }
function findNamed(doc, name) {
  try { return doc.pageItems.getByName(name); } catch (e) {}
  for (var i = 0; i < doc.textFrames.length; i++) if (doc.textFrames[i].name === name) return doc.textFrames[i];
  return null;
}
`;

export function registerPS(server, { text, errText, registerAsset }) {
  server.registerTool(
    "ps_replace_smart_object",
    {
      title: "Put artwork into a Photoshop mockup",
      description:
        "Open a mockup PSD, replace the contents of one or more smart-object layers (by layer name) with image " +
        "files — e.g. drop a campaign visual onto a store fixture, screen or poster mockup — then save the result " +
        "(.png/.jpg/.psd/.tif). The mockup file itself is not changed. If a layer name is wrong, the error lists " +
        "the smart-object layers in the file.",
      inputSchema: {
        mockup_psd: z.string(),
        replacements: z.array(z.object({ layer: z.string(), image_path: z.string() })).min(1),
        output_path: z.string().describe("Extension chooses the format."),
        jpg_quality: z.number().int().min(1).max(12).optional(),
        keep_open: z.boolean().optional().describe("Leave the edited mockup open in Photoshop (default false)."),
      },
    },
    async (a) => {
      try {
        const jsx = `${PS_LIB}
var doc = app.open(new File(${lit(esPath(a.mockup_psd))})), reps = ${lit(a.replacements.map((r) => ({ layer: r.layer, image: esPath(r.image_path) })))}, done = [];
try {
  for (var i = 0; i < reps.length; i++) {
    var L = findLayer(doc, reps[i].layer);
    if (!L || L.kind != LayerKind.SMARTOBJECT) throw new Error('Smart object layer "' + reps[i].layer + '" not found. Smart objects: ' + smartNames(doc).join(', '));
    if (!new File(reps[i].image).exists) throw new Error('Image not found: ' + reps[i].image);
    replaceSO(doc, L, reps[i].image); done.push(reps[i].layer);
  }
  var out = saveOut(doc, ${lit(esPath(a.output_path))}, ${lit(a.jpg_quality ?? 10)});
} finally { if (!${lit(!!a.keep_open)}) doc.close(SaveOptions.DONOTSAVECHANGES); }
return { replaced: done, output: out };`;
        const r = await runJSX("ps", jsx, 600000);
        registerAsset?.({ app: "ps", kind: path.extname(a.output_path).slice(1), path: a.output_path, meta: { mockup: a.mockup_psd } });
        return text(r);
      } catch (e) {
        return errText(e);
      }
    }
  );

  server.registerTool(
    "ps_batch_export",
    {
      title: "Batch resize and export images in Photoshop",
      description:
        "Open each image/PSD, make sized versions and save them (.png/.jpg/.tif) — e.g. one visual at every " +
        "screen size. fit: 'cover' fills the size and crops the overflow (centred); 'contain' fits inside and pads " +
        "with pad_color; 'width'/'height' scale to that dimension only. Originals are not changed.",
      inputSchema: {
        files: z.array(z.string()).optional(),
        folder: z.string().optional().describe("Use every image/PSD in this folder (not recursive)."),
        sizes: z.array(z.object({
          width: z.number().int(),
          height: z.number().int(),
          fit: z.enum(["cover", "contain", "width", "height"]).optional(),
          suffix: z.string().optional().describe("Default _<w>x<h>."),
        })).min(1),
        format: z.enum(["png", "jpg", "tif"]).optional().describe("Default jpg."),
        jpg_quality: z.number().int().min(1).max(12).optional(),
        pad_color: z.string().optional().describe("Hex colour for 'contain' padding (default #000000)."),
        output_folder: z.string(),
      },
    },
    async (a) => {
      try {
        let files = a.files || [];
        if (a.folder) files = files.concat(fs.readdirSync(a.folder).filter((f) => /\.(psd|psb|png|jpe?g|tiff?|webp)$/i.test(f)).map((f) => path.join(a.folder, f)));
        if (!files.length) throw new Error("No input files.");
        const fmt = a.format || "jpg";
        const jobs = files.map((f) => ({ src: esPath(f), base: path.basename(f, path.extname(f)) }));
        const jsx = `${PS_LIB}
var jobs = ${lit(jobs)}, sizes = ${lit(a.sizes)}, outDir = ${lit(esPath(a.output_folder))}, outs = [], errs = [];
var oldUnits = app.preferences.rulerUnits; app.preferences.rulerUnits = Units.PIXELS;
var pad = ${lit((a.pad_color || "#000000").replace("#", ""))};
try {
  for (var j = 0; j < jobs.length; j++) {
    var src;
    try { src = app.open(new File(jobs[j].src)); } catch (e) { errs.push(jobs[j].src + ': ' + e); continue; }
    for (var s = 0; s < sizes.length; s++) {
      var S = sizes[s], fit = S.fit || 'cover', d = src.duplicate();
      var w = d.width.as('px'), h = d.height.as('px');
      if (fit === 'width') d.resizeImage(UnitValue(S.width, 'px'), null, null, ResampleMethod.BICUBICAUTOMATIC);
      else if (fit === 'height') d.resizeImage(null, UnitValue(S.height, 'px'), null, ResampleMethod.BICUBICAUTOMATIC);
      else {
        var k = fit === 'cover' ? Math.max(S.width / w, S.height / h) : Math.min(S.width / w, S.height / h);
        d.resizeImage(UnitValue(Math.round(w * k), 'px'), UnitValue(Math.round(h * k), 'px'), null, ResampleMethod.BICUBICAUTOMATIC);
        if (fit === 'contain') { var c = new SolidColor(); c.rgb.hexValue = pad; app.backgroundColor = c; }
        d.resizeCanvas(UnitValue(S.width, 'px'), UnitValue(S.height, 'px'), AnchorPosition.MIDDLECENTER);
      }
      var name = jobs[j].base + (S.suffix !== undefined ? S.suffix : ('_' + S.width + 'x' + S.height)) + '.' + ${lit(fmt)};
      outs.push(saveOut(d, outDir + '/' + name, ${lit(a.jpg_quality ?? 10)}));
      d.close(SaveOptions.DONOTSAVECHANGES);
    }
    src.close(SaveOptions.DONOTSAVECHANGES);
  }
} finally { app.preferences.rulerUnits = oldUnits; }
return { written: outs.length, outputs: outs, errors: errs };`;
        return text(await runJSX("ps", jsx, Math.max(300000, files.length * a.sizes.length * 30000)));
      } catch (e) {
        return errText(e);
      }
    }
  );

}

export function registerAI(server, { text, errText, registerAsset }) {
  server.registerTool(
    "ai_data_merge",
    {
      title: "Make Illustrator versions from a spreadsheet",
      description:
        "For each row of a CSV/TSV (or inline rows): open an Illustrator template, fill named text frames and " +
        "swap named placed images from columns, then export (.pdf/.png/.svg/.ai) — e.g. price cards, shelf " +
        "talkers, store-specific signage. Name items in the Layers panel to target them. Test with max_rows: 1.",
      inputSchema: {
        template: z.string().describe("Absolute path to the .ai template."),
        csv_path: z.string().optional(),
        rows: z.array(z.record(z.string())).optional(),
        text_columns: z.record(z.string()).optional().describe("{ itemName: columnName }"),
        image_columns: z.record(z.string()).optional().describe("{ placedItemName: columnName holding an image path }"),
        name_column: z.string().optional(),
        format: z.enum(["pdf", "png", "svg", "ai"]).optional().describe("Default pdf."),
        png_scale: z.number().optional().describe("PNG scale percent (default 100)."),
        output_folder: z.string(),
        max_rows: z.number().int().optional(),
      },
    },
    async (a) => {
      try {
        let data = loadRows(a);
        if (a.max_rows) data = data.slice(0, a.max_rows);
        const fmt = a.format || "pdf";
        const jobs = data.map((r, i) => ({
          out: esPath(path.join(a.output_folder, `${safeName(a.name_column ? r[a.name_column] : `${path.basename(a.template, ".ai")}_${String(i + 1).padStart(3, "0")}`)}.${fmt}`)),
          text: Object.fromEntries(Object.entries(a.text_columns || {}).map(([k, c]) => [k, r[c] ?? ""])),
          img: Object.fromEntries(Object.entries(a.image_columns || {}).filter(([, c]) => r[c]).map(([k, c]) => [k, esPath(r[c])])),
        }));
        const jsx = `${AI_LIB}
var jobs = ${lit(jobs)}, tpl = new File(${lit(esPath(a.template))}), fmt = ${lit(fmt)}, outs = [], missing = {};
if (!tpl.exists) throw new Error('Template not found: ' + tpl.fsName);
new Folder(${lit(esPath(a.output_folder))}).create();
app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
for (var j = 0; j < jobs.length; j++) {
  var doc = app.open(tpl);
  try {
    for (var n in jobs[j].text) { var it = findNamed(doc, n); if (it && it.typename === 'TextFrame') it.contents = jobs[j].text[n]; else missing[n] = true; }
    for (var m in jobs[j].img) { var p = findNamed(doc, m); if (p && p.typename === 'PlacedItem') p.file = new File(jobs[j].img[m]); else missing[m] = true; }
    var f = new File(jobs[j].out);
    if (fmt === 'pdf') { var po = new PDFSaveOptions(); po.preserveEditability = false; doc.saveAs(f, po); }
    else if (fmt === 'ai') doc.saveAs(f, new IllustratorSaveOptions());
    else if (fmt === 'svg') { var so = new ExportOptionsSVG(); so.embedRasterImages = true; doc.exportFile(f, ExportType.SVG, so); }
    else { var pn = new ExportOptionsPNG24(); pn.artBoardClipping = true; pn.horizontalScale = pn.verticalScale = ${lit(a.png_scale ?? 100)}; doc.exportFile(f, ExportType.PNG24, pn); }
    outs.push(f.fsName);
  } finally { doc.close(SaveOptions.DONOTSAVECHANGES); }
}
app.userInteractionLevel = UserInteractionLevel.DISPLAYALERTS;
var miss = []; for (var k in missing) miss.push(k);
return { written: outs.length, outputs: outs, items_not_found: miss };`;
        return text(await runJSX("ai", jsx, Math.max(300000, jobs.length * 30000)));
      } catch (e) {
        return errText(e);
      }
    }
  );

  server.registerTool(
    "ai_recolor_to_palette",
    {
      title: "Snap Illustrator colours to a brand palette",
      description:
        "Find every fill/stroke colour in the active document (paths, compound paths, text) and map each to the " +
        "nearest colour in the given palette. dry_run (default true) only reports what would change, with " +
        "off-palette colours and counts — useful as a brand check. Set dry_run false to apply (undoable).",
      inputSchema: {
        palette: z.array(z.string()).min(1).describe("Hex colours, e.g. ['#E30613', '#FFFFFF', '#1D1D1B']."),
        dry_run: z.boolean().optional(),
        tolerance: z.number().optional().describe("Colours within this RGB distance are treated as on-palette (default 6)."),
      },
    },
    async ({ palette, dry_run, tolerance }) => {
      try {
        const jsx = `${AI_LIB}
if (!app.documents.length) throw new Error('No open document.');
var doc = app.activeDocument, pal = ${lit(palette)}, P = [], apply = ${lit(dry_run === false)}, tol = ${lit(tolerance ?? 6)};
for (var i = 0; i < pal.length; i++) P.push(hexToRGB(pal[i]));
var found = {}, changed = 0;
function nearest(rgb) { var best = 0, bd = 1e9; for (var i = 0; i < P.length; i++) { var d = Math.sqrt(Math.pow(rgb[0]-P[i][0],2)+Math.pow(rgb[1]-P[i][1],2)+Math.pow(rgb[2]-P[i][2],2)); if (d < bd) { bd = d; best = i; } } return { i: best, d: bd }; }
function handle(color, setter) {
  var rgb = toRGB(color); if (!rgb) return;
  var n = nearest(rgb), key = hex(rgb);
  if (!found[key]) found[key] = { count: 0, nearest: pal[n.i], distance: Math.round(n.d), on_palette: n.d <= tol };
  found[key].count++;
  if (apply && n.d > 0.5) { var c = new RGBColor(); c.red = P[n.i][0]; c.green = P[n.i][1]; c.blue = P[n.i][2]; setter(c); changed++; }
}
for (var p = 0; p < doc.pathItems.length; p++) { var it = doc.pathItems[p]; if (it.locked) continue;
  if (it.filled) handle(it.fillColor, function (c) { it.fillColor = c; });
  if (it.stroked) handle(it.strokeColor, function (c) { it.strokeColor = c; }); }
var chars = 0;
for (var t = 0; t < doc.textFrames.length && chars < 20000; t++) { var runs = doc.textFrames[t].textRanges;
  for (var r = 0; r < runs.length && chars < 20000; r++, chars++) { var ca = runs[r].characterAttributes;
    handle(ca.fillColor, function (c) { ca.fillColor = c; }); } }
var off = [], list = [];
for (var k in found) { list.push({ color: k, uses: found[k].count, nearest: found[k].nearest, distance: found[k].distance, on_palette: found[k].on_palette }); if (!found[k].on_palette) off.push(k); }
return { document: doc.name, applied: apply, changes: changed, distinct_colors: list.length, off_palette: off, colors: list };`;
        return text(await runJSX("ai", jsx, 600000));
      } catch (e) {
        return errText(e);
      }
    }
  );
}
