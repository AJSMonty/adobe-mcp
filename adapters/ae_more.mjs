// After Effects: template filling, data-driven versions, render queue / Media Encoder.
// Ported from the Barrows line of adobe-mcp (contributions by Derrin Byrne).
import { z } from "zod";
import path from "node:path";
import fs from "node:fs";
import { runJSX } from "../core/bridge.mjs";
import { lit, esPath, loadRows, safeName } from "../core/helpers.mjs";

// Shared ExtendScript helpers (ES3).
const AE_LIB = `
function findComp(name) {
  for (var i = 1; i <= app.project.numItems; i++) {
    var it = app.project.item(i);
    if (it instanceof CompItem && it.name === name) return it;
  }
  var names = [];
  for (var j = 1; j <= app.project.numItems; j++) if (app.project.item(j) instanceof CompItem) names.push(app.project.item(j).name);
  throw new Error('Comp "' + name + '" not found. Comps: ' + names.slice(0, 40).join(', '));
}
var __footCache = {};
function importFootage(p) {
  if (__footCache[p]) return __footCache[p];
  var f = new File(p);
  if (!f.exists) throw new Error('File not found: ' + p);
  for (var i = 1; i <= app.project.numItems; i++) {
    var it = app.project.item(i);
    if (it instanceof FootageItem && it.file && it.file.fsName === f.fsName) { __footCache[p] = it; return it; }
  }
  var item = app.project.importFile(new ImportOptions(f));
  __footCache[p] = item;
  return item;
}
function setText(layer, value) {
  var st = layer.property('ADBE Text Properties').property('ADBE Text Document');
  if (st.numKeys > 0) {
    for (var k = 1; k <= st.numKeys; k++) { var tdk = st.keyValue(k); tdk.text = String(value); st.setValueAtKey(k, tdk); }
  } else { var td = st.value; td.text = String(value); st.setValue(td); }
}
function applyFields(comp, textMap, footMap, report) {
  for (var ln in textMap) {
    var L = comp.layer(ln);
    if (!L) { report.missing.push(ln); continue; }
    if (!(L instanceof TextLayer)) { report.missing.push(ln + ' (not a text layer)'); continue; }
    setText(L, textMap[ln]); report.text++;
  }
  for (var fn in footMap) {
    var F = comp.layer(fn);
    if (!F) { report.missing.push(fn); continue; }
    if (!footMap[fn]) continue;
    F.replaceSource(importFootage(footMap[fn]), false); report.footage++;
  }
}
function queueComp(comp, opts) {
  var rq = app.project.renderQueue.items.add(comp);
  if (opts.render_settings_template) {
    try { rq.applyTemplate(opts.render_settings_template); }
    catch (e) { throw new Error('Render settings template "' + opts.render_settings_template + '" not found. Available: ' + rq.templates.join(', ')); }
  }
  var om = rq.outputModule(1);
  if (opts.output_module_template) {
    try { om.applyTemplate(opts.output_module_template); }
    catch (e2) { throw new Error('Output module template "' + opts.output_module_template + '" not found. Available: ' + om.templates.join(', ')); }
  }
  var folder = new Folder(opts.output_folder);
  if (!folder.exists) folder.create();
  om.file = new File(opts.output_folder + '/' + (opts.file_name || comp.name));
  return { comp: comp.name, output: om.file.fsName };
}
function startQueue(mode) {
  if (mode === 'render') { app.project.renderQueue.render(); return 'rendered'; }
  if (mode === 'ame') { app.project.renderQueue.queueInAME(true); return 'sent to Media Encoder (rendering there)'; }
  if (mode === 'ame_queue') { app.project.renderQueue.queueInAME(false); return 'sent to Media Encoder queue (not started)'; }
  return 'queued in After Effects (not started)';
}
`;

const renderSchema = {
  output_folder: z.string().describe("Folder for rendered files (created if missing)."),
  output_module_template: z.string().optional().describe("AE output module template name, e.g. 'H.264 - Match Render Settings - 15 Mbps'. Omit for AE's default."),
  render_settings_template: z.string().optional().describe("AE render settings template name, e.g. 'Best Settings'."),
  start: z.enum(["none", "render", "ame", "ame_queue"]).optional()
    .describe("none = just queue (default); render = render now in AE (blocks); ame = send to Media Encoder and start; ame_queue = send to Media Encoder without starting."),
};

export function register(server, { text, errText, registerAsset }) {
  server.registerTool(
    "ae_template_fill",
    {
      title: "Fill an After Effects template comp",
      description:
        "Set text layers and swap footage/image layers in a comp by layer name — the reliable way to customise " +
        "a template. Optionally duplicate the comp first so the template stays untouched (note: duplicating a " +
        "comp does not duplicate precomps inside it; edit precomps directly if the layers live there).",
      inputSchema: {
        comp: z.string().describe("Comp name."),
        duplicate_as: z.string().optional().describe("Duplicate the comp under this name and edit the copy."),
        text: z.record(z.string()).optional().describe("{ layerName: newText }"),
        footage: z.record(z.string()).optional().describe("{ layerName: absolutePathToReplacementFile }"),
      },
    },
    async ({ comp, duplicate_as, text: textMap, footage }) => {
      try {
        const jsx = `${AE_LIB}
var c = findComp(${lit(comp)});
if (${lit(duplicate_as || null)}) { c = c.duplicate(); c.name = ${lit(duplicate_as || "")}; }
var rep = { text: 0, footage: 0, missing: [] };
applyFields(c, ${lit(textMap || {})}, ${lit(Object.fromEntries(Object.entries(footage || {}).map(([k, v]) => [k, esPath(v)])))}, rep);
return { comp: c.name, text_layers_set: rep.text, footage_replaced: rep.footage, layers_not_found: rep.missing };`;
        return text(await runJSX("ae", jsx, 300000));
      } catch (e) {
        return errText(e);
      }
    }
  );

  server.registerTool(
    "ae_versions_from_data",
    {
      title: "Make After Effects versions from a spreadsheet",
      description:
        "Data-driven versioning: for each row of a CSV/TSV (or inline rows), duplicate a template comp, fill " +
        "its text and footage layers from columns, and optionally queue/render every version. Use for price " +
        "changes, store/region variants, multiple languages, promo lists. Test with max_rows: 1 first.",
      inputSchema: {
        comp: z.string().describe("Template comp name."),
        csv_path: z.string().optional().describe("Path to a .csv or .tsv with a header row."),
        rows: z.array(z.record(z.string())).optional().describe("Inline rows instead of csv_path."),
        text_columns: z.record(z.string()).optional().describe("{ layerName: columnName } for text layers."),
        footage_columns: z.record(z.string()).optional().describe("{ layerName: columnName } where the column holds a file path."),
        name_column: z.string().optional().describe("Column used to name each version (default: row number)."),
        name_prefix: z.string().optional().describe("Prefix for version names (default: template comp name)."),
        max_rows: z.number().int().optional().describe("Only process the first N rows (good for a test run)."),
        render: z.object(renderSchema).optional().describe("Queue every version for rendering."),
      },
    },
    async ({ comp, csv_path, rows, text_columns, footage_columns, name_column, name_prefix, max_rows, render }) => {
      try {
        let data = loadRows({ rows, csv_path });
        if (max_rows) data = data.slice(0, max_rows);
        const jobs = data.map((r, i) => {
          const name = `${name_prefix ?? comp} - ${safeName(name_column ? r[name_column] : String(i + 1).padStart(3, "0"))}`;
          const t = {}, f = {};
          for (const [layer, col] of Object.entries(text_columns || {})) {
            if (!(col in r)) throw new Error(`Column "${col}" not in data. Columns: ${Object.keys(r).join(", ")}`);
            t[layer] = r[col];
          }
          for (const [layer, col] of Object.entries(footage_columns || {})) if (r[col]) f[layer] = esPath(r[col]);
          return { name, text: t, footage: f };
        });
        const jsx = `${AE_LIB}
var tpl = findComp(${lit(comp)});
var jobs = ${lit(jobs)}, render = ${lit(render ? { ...render, output_folder: esPath(render.output_folder) } : null)};
var out = [], missing = {};
var folder = app.project.items.addFolder(${lit(`${comp} versions`)});
for (var i = 0; i < jobs.length; i++) {
  var c = tpl.duplicate(); c.name = jobs[i].name; c.parentFolder = folder;
  var rep = { text: 0, footage: 0, missing: [] };
  applyFields(c, jobs[i].text, jobs[i].footage, rep);
  for (var m = 0; m < rep.missing.length; m++) missing[rep.missing[m]] = true;
  var entry = { comp: c.name };
  if (render) entry.output = queueComp(c, { output_folder: render.output_folder, output_module_template: render.output_module_template,
    render_settings_template: render.render_settings_template, file_name: c.name }).output;
  out.push(entry);
}
var started = render ? startQueue(render.start || 'none') : null;
var miss = []; for (var k in missing) miss.push(k);
return { versions: out.length, project_folder: folder.name, items: out, layers_not_found: miss, render_status: started };`;
        const timeout = render?.start === "render" ? 6 * 3600 * 1000 : 600000;
        return text(await runJSX("ae", jsx, timeout));
      } catch (e) {
        return errText(e);
      }
    }
  );

  server.registerTool(
    "ae_queue_render",
    {
      title: "Queue After Effects comps for rendering",
      description:
        "Add one or more comps to the render queue with chosen output module / render settings templates and " +
        "an output folder, then optionally render now or hand them to Adobe Media Encoder. If a template name " +
        "is wrong, the error lists the available templates.",
      inputSchema: { comps: z.array(z.string()).min(1).describe("Comp names."), ...renderSchema },
    },
    async ({ comps, output_folder, output_module_template, render_settings_template, start }) => {
      try {
        const jsx = `${AE_LIB}
var names = ${lit(comps)}, out = [];
for (var i = 0; i < names.length; i++) out.push(queueComp(findComp(names[i]), { output_folder: ${lit(esPath(output_folder))},
  output_module_template: ${lit(output_module_template || null)}, render_settings_template: ${lit(render_settings_template || null)} }));
return { queued: out, status: startQueue(${lit(start || "none")}) };`;
        const r = await runJSX("ae", jsx, start === "render" ? 6 * 3600 * 1000 : 300000);
        if (start === "render" && registerAsset)
          for (const q of r.queued || []) {
            const dir = path.dirname(q.output);
            try {
              const f = fs.readdirSync(dir).find((n) => n.startsWith(path.basename(q.output)));
              if (f) registerAsset({ app: "ae", kind: "video", path: path.join(dir, f), meta: { comp: q.comp } });
            } catch { /* ignore */ }
          }
        return text(r);
      } catch (e) {
        return errText(e);
      }
    }
  );
}
