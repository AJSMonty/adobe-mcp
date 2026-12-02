// InDesign adapter (ExtendScript via AppleScript `do script` on macOS, COM DoScript on Windows).
// Ported from the Barrows line of adobe-mcp (contributions by Derrin Byrne).
import { z } from "zod";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runJSX, downscalePng } from "../core/bridge.mjs";
import { lit, esPath } from "../core/helpers.mjs";

const ID_LIB = `
var __uil = app.scriptPreferences.userInteractionLevel;
app.scriptPreferences.userInteractionLevel = UserInteractionLevels.NEVER_INTERACT;
function restoreUI() { app.scriptPreferences.userInteractionLevel = __uil; }
function docFor(p) {
  if (p) {
    var f = new File(p);
    for (var i = 0; i < app.documents.length; i++) if (app.documents[i].saved && app.documents[i].fullName.fsName === f.fsName) return app.documents[i];
    if (!f.exists) throw new Error('File not found: ' + p);
    return app.open(f);
  }
  if (!app.documents.length) throw new Error('No InDesign document is open.');
  return app.activeDocument;
}
`;

export function register(server, { text, errText, registerAsset }) {
  server.registerTool(
    "id_run_extendscript",
    {
      title: "Run ExtendScript in InDesign",
      description:
        "Execute ExtendScript (JSX) inside InDesign and return the result. Runs as a function body: end with " +
        "`return <value>`. ES3 only. Key DOM: app.documents, activeDocument.pages, textFrames, allPageItems, " +
        "paragraphStyles, links, exportFile(ExportFormat.PDF_TYPE, file, false, preset). Measurements use the " +
        "document's units (viewPreferences). Set app.scriptPreferences.userInteractionLevel to NEVER_INTERACT to avoid dialogs.",
      inputSchema: {
        code: z.string().describe("ExtendScript function body."),
        timeout_seconds: z.number().optional().describe("Max seconds (default 120)."),
      },
    },
    async ({ code, timeout_seconds }) => {
      try {
        const r = await runJSX("id", code, (timeout_seconds ?? 120) * 1000);
        return text({ ok: true, result: r === undefined ? null : r });
      } catch (e) {
        return errText(e);
      }
    }
  );

  server.registerTool(
    "id_get_state",
    {
      title: "Inspect open InDesign documents",
      description:
        "Lists open documents; for the active one returns pages, size, layers, named text frames with a preview " +
        "of their text, paragraph styles, links (flagging missing/modified), missing fonts and data-merge fields.",
      inputSchema: {},
    },
    async () => {
      try {
        const jsx = `
var out = { documents: [], active: null };
for (var i = 0; i < app.documents.length; i++) out.documents.push(app.documents[i].name);
if (app.documents.length) {
  var d = app.activeDocument, a = { name: d.name, pages: d.pages.length, width: d.documentPreferences.pageWidth,
    height: d.documentPreferences.pageHeight, units: String(d.viewPreferences.horizontalMeasurementUnits), layers: [], text_frames: [],
    paragraph_styles: [], links: [], missing_fonts: [], merge_fields: [] };
  for (var l = 0; l < d.layers.length; l++) a.layers.push(d.layers[l].name);
  var tfs = d.textFrames;
  for (var t = 0; t < tfs.length && t < 200; t++) { var tf = tfs[t];
    var pg = null; try { pg = tf.parentPage ? tf.parentPage.name : null; } catch (e) {}
    a.text_frames.push({ name: tf.name || tf.label || '', page: pg, text: String(tf.contents).substr(0, 80) }); }
  for (var s = 0; s < d.paragraphStyles.length; s++) a.paragraph_styles.push(d.paragraphStyles[s].name);
  for (var k = 0; k < d.links.length && k < 300; k++) { var L = d.links[k];
    a.links.push({ name: L.name, status: L.status == LinkStatus.LINK_MISSING ? 'missing' : (L.status == LinkStatus.LINK_OUT_OF_DATE ? 'modified' : 'ok') }); }
  for (var f = 0; f < d.fonts.length; f++) if (d.fonts[f].status != FontStatus.INSTALLED) a.missing_fonts.push(d.fonts[f].name);
  try { var flds = d.dataMergeProperties.dataMergeFields; for (var m = 0; m < flds.length; m++) a.merge_fields.push(flds[m].fieldName); } catch (e) {}
  out.active = a;
}
return out;`;
        return text(await runJSX("id", jsx, 120000));
      } catch (e) {
        return errText(e);
      }
    }
  );

  server.registerTool(
    "id_fill_text",
    {
      title: "Fill named text frames in InDesign",
      description:
        "Set the text of frames by their name (Layers panel) or script label in the active document (or a given " +
        "file). Keeps the frame's formatting. Unmatched names are reported with the available frame names.",
      inputSchema: {
        fields: z.record(z.string()).describe("{ frameName: newText }"),
        document_path: z.string().optional().describe("Open this file instead of using the active document."),
        save: z.boolean().optional().describe("Save the document afterwards (default false)."),
      },
    },
    async ({ fields, document_path, save }) => {
      try {
        const jsx = `${ID_LIB}
try {
  var d = docFor(${lit(document_path ? esPath(document_path) : null)}), fields = ${lit(fields)}, set = [], missing = [], names = [];
  var items = d.allPageItems;
  for (var key in fields) {
    var hit = 0;
    for (var i = 0; i < items.length; i++) { var it = items[i];
      if (it.constructor.name === 'TextFrame' && (it.name === key || it.label === key)) { it.contents = fields[key]; hit++; } }
    if (hit) set.push(key); else missing.push(key);
  }
  if (missing.length) for (var j = 0; j < items.length; j++) if (items[j].constructor.name === 'TextFrame' && (items[j].name || items[j].label)) names.push(items[j].name || items[j].label);
  var over = 0; for (var o = 0; o < d.textFrames.length; o++) if (d.textFrames[o].overflows) over++;
  if (${lit(!!save)}) d.save();
  return { document: d.name, set: set, not_found: missing, available_frame_names: names, frames_with_overset_text: over };
} finally { restoreUI(); }`;
        return text(await runJSX("id", jsx, 120000));
      } catch (e) {
        return errText(e);
      }
    }
  );

  server.registerTool(
    "id_export",
    {
      title: "Export an InDesign document",
      description:
        "Export the active document (or a given file) to PDF (with a named PDF preset such as '[High Quality " +
        "Print]' or '[Press Quality]'), PNG or JPG. Page ranges like '1-3,5'. PNG/JPG export one file per page.",
      inputSchema: {
        output_path: z.string().describe("Absolute path; extension chooses the format (.pdf/.png/.jpg)."),
        document_path: z.string().optional(),
        pdf_preset: z.string().optional().describe("Default '[High Quality Print]'."),
        pages: z.string().optional().describe("Page range, default all."),
        resolution: z.number().optional().describe("PNG/JPG ppi (default 150)."),
      },
    },
    async (a) => {
      try {
        const ext = path.extname(a.output_path).toLowerCase();
        const jsx = `${ID_LIB}
try {
  var d = docFor(${lit(a.document_path ? esPath(a.document_path) : null)}), f = new File(${lit(esPath(a.output_path))}), ext = ${lit(ext)};
  new Folder(f.parent.fsName).create();
  var range = ${lit(a.pages || null)};
  if (ext === '.pdf') {
    var pname = ${lit(a.pdf_preset || "[High Quality Print]")}, preset = app.pdfExportPresets.itemByName(pname);
    if (!preset.isValid) { var names = []; for (var i = 0; i < app.pdfExportPresets.length; i++) names.push(app.pdfExportPresets[i].name);
      throw new Error('PDF preset "' + pname + '" not found. Presets: ' + names.join(', ')); }
    app.pdfExportPreferences.pageRange = range ? range : PageRange.ALL_PAGES;
    d.exportFile(ExportFormat.PDF_TYPE, f, false, preset);
  } else if (ext === '.png') {
    var pp = app.pngExportPreferences; pp.exportResolution = ${lit(a.resolution ?? 150)};
    pp.pngExportRange = range ? PNGExportRangeEnum.EXPORT_RANGE : PNGExportRangeEnum.EXPORT_ALL; if (range) pp.pageString = range;
    d.exportFile(ExportFormat.PNG_FORMAT, f, false);
  } else if (ext === '.jpg' || ext === '.jpeg') {
    var jp = app.jpegExportPreferences; jp.exportResolution = ${lit(a.resolution ?? 150)}; jp.jpegQuality = JPEGOptionsQuality.MAXIMUM;
    jp.jpegExportRange = range ? ExportRangeOrAllPages.EXPORT_RANGE : ExportRangeOrAllPages.EXPORT_ALL; if (range) jp.pageString = range;
    d.exportFile(ExportFormat.JPG, f, false);
  } else throw new Error('Use .pdf, .png or .jpg');
  return { document: d.name, output: f.fsName };
} finally { restoreUI(); }`;
        const r = await runJSX("id", jsx, 600000);
        registerAsset?.({ app: "id", kind: ext.slice(1), path: a.output_path, meta: { doc: r.document } });
        return text(r);
      } catch (e) {
        return errText(e);
      }
    }
  );

  server.registerTool(
    "id_save_preview",
    {
      title: "Preview an InDesign page",
      description: "Render one page of the active document as an image and return it inline, so Claude can see the layout.",
      inputSchema: {
        page: z.string().optional().describe("Page name/number (default 1)."),
        max_width: z.number().optional().describe("Max preview width in px (default 1024)."),
      },
    },
    async ({ page, max_width }) => {
      try {
        const pngPath = path.join(os.tmpdir(), `adobe_mcp_id_preview_${Date.now()}.png`);
        const jsx = `${ID_LIB}
try {
  var d = docFor(null), pp = app.pngExportPreferences;
  pp.exportResolution = 96; pp.pngExportRange = PNGExportRangeEnum.EXPORT_RANGE; pp.pageString = ${lit(page || "1")};
  d.exportFile(ExportFormat.PNG_FORMAT, new File(${lit(esPath(pngPath))}), false);
  return { document: d.name, page: ${lit(page || "1")}, pages: d.pages.length };
} finally { restoreUI(); }`;
        const meta = await runJSX("id", jsx, 180000);
        if (!fs.existsSync(pngPath)) throw new Error("Preview image was not written.");
        await downscalePng(pngPath, max_width ?? 1024);
        const data = fs.readFileSync(pngPath).toString("base64");
        fs.rmSync(pngPath, { force: true });
        return { content: [{ type: "text", text: JSON.stringify(meta) }, { type: "image", data, mimeType: "image/png" }] };
      } catch (e) {
        return errText(e);
      }
    }
  );

  server.registerTool(
    "id_data_merge",
    {
      title: "Run an InDesign data merge",
      description:
        "Run InDesign's built-in Data Merge on a template that already has merge fields placed (see id_get_state " +
        "→ merge_fields) using a CSV/TXT data file, then export the merged result as a PDF. The template is not changed.",
      inputSchema: {
        template: z.string().describe("Absolute path to the .indd template."),
        data_path: z.string().describe("CSV (comma) or TXT (tab) data file; headers must match the template's fields."),
        output_pdf: z.string(),
        pdf_preset: z.string().optional(),
      },
    },
    async (a) => {
      try {
        const jsx = `${ID_LIB}
try {
  var tpl = app.open(new File(${lit(esPath(a.template))})), merged;
  try {
    tpl.dataMergeProperties.selectDataSource(new File(${lit(esPath(a.data_path))}));
    tpl.dataMergeProperties.mergeRecords();
    merged = app.activeDocument;
    var preset = app.pdfExportPresets.itemByName(${lit(a.pdf_preset || "[High Quality Print]")});
    if (!preset.isValid) preset = app.pdfExportPresets[0];
    app.pdfExportPreferences.pageRange = PageRange.ALL_PAGES;
    var out = new File(${lit(esPath(a.output_pdf))}); new Folder(out.parent.fsName).create();
    merged.exportFile(ExportFormat.PDF_TYPE, out, false, preset);
    var pages = merged.pages.length;
  } finally {
    if (merged && merged !== tpl) merged.close(SaveOptions.NO);
    tpl.close(SaveOptions.NO);
  }
  return { output: out.fsName, pages: pages };
} finally { restoreUI(); }`;
        const r = await runJSX("id", jsx, 1200000);
        registerAsset?.({ app: "id", kind: "pdf", path: a.output_pdf, meta: { merge: a.data_path } });
        return text(r);
      } catch (e) {
        return errText(e);
      }
    }
  );
}
