// Asset tools (what people use Adobe Bridge for): batch rename + XMP metadata.
// Ported from the Barrows line of adobe-mcp (contributions by Derrin Byrne).
// Renaming is done directly on disk. Metadata uses Adobe's XMP library inside whichever
// Adobe app is already open (Photoshop, Illustrator, InDesign or After Effects).
import { z } from "zod";
import fs from "node:fs";
import path from "node:path";
import { runJSX } from "../core/bridge.mjs";
import { lit, esPath, walk, runningApps } from "../core/helpers.mjs";

const XMP_LIB = `
if (ExternalObject.AdobeXMPScript == undefined) ExternalObject.AdobeXMPScript = new ExternalObject('lib:AdobeXMPScript');
var NS = XMPConst.NS_DC;
function arr(x, prop) { var o = []; var n = x.countArrayItems(NS, prop); for (var i = 1; i <= n; i++) o.push(String(x.getArrayItem(NS, prop, i))); return o; }
function loc(x, prop) { try { var v = x.getLocalizedText(NS, prop, null, 'x-default'); return v ? String(v) : ''; } catch (e) { return ''; } }
function readMeta(p) {
  var xf = new XMPFile(p, XMPConst.UNKNOWN, XMPConst.OPEN_FOR_READ), x = xf.getXMP(); xf.closeFile();
  if (!x) return { file: p, title: '', description: '', keywords: [], creator: [], copyright: '' };
  return { file: p, title: loc(x, 'title'), description: loc(x, 'description'), keywords: arr(x, 'subject'), creator: arr(x, 'creator'), copyright: loc(x, 'rights') };
}
`;

async function pickHost(host) {
  if (host) return host;
  const open = await runningApps();
  for (const k of ["ps", "ai", "id", "ae"]) if (open[k]) return k;
  throw new Error("Metadata needs one of Photoshop, Illustrator, InDesign or After Effects to be open (it uses their XMP library). Open one and try again.");
}

function collect(files, folder, recursive, exts) {
  let out = [...(files || [])];
  if (folder) {
    const re = exts?.length ? new RegExp(`\\.(${exts.map((e) => e.replace(/^\./, "")).join("|")})$`, "i") : null;
    out = out.concat(walk(folder, { maxDepth: recursive ? 10 : 0, filter: (f) => !re || re.test(f) }));
  }
  return out;
}

export function register(server, { text, errText }) {
  server.registerTool(
    "assets_batch_rename",
    {
      title: "Batch rename files",
      description:
        "Rename many files using a pattern, like Adobe Bridge's Batch Rename. Tokens: {name} original name, " +
        "{n} counter (pad with {n:3}), {ext} extension, {parent} folder name, {date} YYYY-MM-DD (file modified), " +
        "plus find/replace (regex). dry_run (default true) shows the before/after list; set false to rename. " +
        "Never overwrites an existing file.",
      inputSchema: {
        folder: z.string().optional(),
        files: z.array(z.string()).optional(),
        extensions: z.array(z.string()).optional().describe("Only these extensions, e.g. ['jpg','png']."),
        recursive: z.boolean().optional(),
        pattern: z.string().optional().describe("New name pattern, default '{name}'. Example: 'XMAS26_{parent}_{n:3}'."),
        find: z.string().optional().describe("Regex to find in the name (applied before the pattern)."),
        replace: z.string().optional(),
        case: z.enum(["keep", "lower", "upper"]).optional(),
        start_number: z.number().int().optional(),
        dry_run: z.boolean().optional(),
      },
    },
    async (a) => {
      try {
        const list = collect(a.files, a.folder, a.recursive, a.extensions).sort((x, y) => x.localeCompare(y, undefined, { numeric: true }));
        if (!list.length) throw new Error("No files matched.");
        let n = a.start_number ?? 1;
        const re = a.find ? new RegExp(a.find, "g") : null;
        const plan = list.map((f) => {
          const ext = path.extname(f), dir = path.dirname(f);
          let name = path.basename(f, ext);
          if (re) name = name.replace(re, a.replace ?? "");
          const st = fs.statSync(f);
          let out = (a.pattern || "{name}")
            .replace(/\{name\}/g, name)
            .replace(/\{parent\}/g, path.basename(dir))
            .replace(/\{date\}/g, st.mtime.toISOString().slice(0, 10))
            .replace(/\{ext\}/g, ext.slice(1))
            .replace(/\{n(?::(\d+))?\}/g, (_, w) => String(n).padStart(Number(w || 0), "0"));
          n++;
          if (a.case === "lower") out = out.toLowerCase();
          if (a.case === "upper") out = out.toUpperCase();
          out = out.replace(/[\\/:*?"<>|]/g, "_");
          return { from: f, to: path.join(dir, out + ext.toLowerCase()) };
        });
        const targets = new Set(), problems = [];
        for (const p of plan) {
          const key = p.to.toLowerCase();
          if (targets.has(key)) problems.push(`Two files would both become ${path.basename(p.to)}`);
          targets.add(key);
          if (p.to.toLowerCase() !== p.from.toLowerCase() && fs.existsSync(p.to) && !plan.some((q) => q.from.toLowerCase() === key))
            problems.push(`${path.basename(p.to)} already exists`);
        }
        const changes = plan.filter((p) => p.from !== p.to);
        if (a.dry_run !== false || problems.length)
          return text({ dry_run: true, files: plan.length, would_rename: changes.length, problems,
            preview: changes.slice(0, 100).map((p) => `${path.basename(p.from)} → ${path.basename(p.to)}`),
            note: problems.length ? "Fix the problems before renaming." : "Run again with dry_run: false to rename." });
        // two-phase rename so swaps/collisions inside the batch are safe
        const temps = changes.map((p, i) => {
          const t = path.join(path.dirname(p.from), `.__rename_${process.pid}_${i}`);
          fs.renameSync(p.from, t);
          return { ...p, t };
        });
        for (const p of temps) fs.renameSync(p.t, p.to);
        return text({ renamed: temps.length });
      } catch (e) {
        return errText(e);
      }
    }
  );

  server.registerTool(
    "assets_read_metadata",
    {
      title: "Read file metadata (XMP)",
      description:
        "Read title, description, keywords, creator and copyright from images, PDFs, videos and Adobe files. " +
        "Uses Adobe's XMP library inside an open Adobe app (Photoshop, Illustrator, InDesign or After Effects).",
      inputSchema: {
        files: z.array(z.string()).optional(),
        folder: z.string().optional(),
        extensions: z.array(z.string()).optional(),
        host: z.enum(["ps", "ai", "id", "ae"]).optional().describe("Which open app to use (default: first one open)."),
      },
    },
    async (a) => {
      try {
        const list = collect(a.files, a.folder, false, a.extensions).slice(0, 500);
        if (!list.length) throw new Error("No files.");
        const host = await pickHost(a.host);
        const jsx = `${XMP_LIB}
var fs = ${lit(list.map(esPath))}, out = [];
for (var i = 0; i < fs.length; i++) { try { out.push(readMeta(new File(fs[i]).fsName)); } catch (e) { out.push({ file: fs[i], error: String(e) }); } }
return out;`;
        return text({ via: host, files: await runJSX(host, jsx, 300000) });
      } catch (e) {
        return errText(e);
      }
    }
  );

  server.registerTool(
    "assets_write_metadata",
    {
      title: "Write file metadata (XMP)",
      description:
        "Set title, description, keywords (replace or add), creator and copyright on many files at once — " +
        "e.g. tag a campaign's assets. Only fields you pass are changed. Uses an open Adobe app's XMP library. " +
        "Files open in an Adobe app should be closed first.",
      inputSchema: {
        files: z.array(z.string()).optional(),
        folder: z.string().optional(),
        extensions: z.array(z.string()).optional(),
        title: z.string().optional(),
        description: z.string().optional(),
        keywords: z.array(z.string()).optional(),
        keyword_mode: z.enum(["add", "replace"]).optional().describe("Default add."),
        creator: z.string().optional(),
        copyright: z.string().optional(),
        host: z.enum(["ps", "ai", "id", "ae"]).optional(),
      },
    },
    async (a) => {
      try {
        const list = collect(a.files, a.folder, false, a.extensions).slice(0, 2000);
        if (!list.length) throw new Error("No files.");
        const host = await pickHost(a.host);
        const set = { title: a.title ?? null, description: a.description ?? null, keywords: a.keywords ?? null,
          mode: a.keyword_mode || "add", creator: a.creator ?? null, copyright: a.copyright ?? null };
        const jsx = `${XMP_LIB}
var fs = ${lit(list.map(esPath))}, S = ${lit(set)}, ok = 0, failed = [];
for (var i = 0; i < fs.length; i++) {
  try {
    var xf = new XMPFile(new File(fs[i]).fsName, XMPConst.UNKNOWN, XMPConst.OPEN_FOR_UPDATE), x = xf.getXMP() || new XMPMeta();
    if (S.title !== null) x.setLocalizedText(NS, 'title', null, 'x-default', S.title);
    if (S.description !== null) x.setLocalizedText(NS, 'description', null, 'x-default', S.description);
    if (S.copyright !== null) x.setLocalizedText(NS, 'rights', null, 'x-default', S.copyright);
    if (S.creator !== null) { x.deleteProperty(NS, 'creator'); x.appendArrayItem(NS, 'creator', S.creator, 0, XMPConst.ARRAY_IS_ORDERED); }
    if (S.keywords !== null) {
      var have = {}; if (S.mode === 'replace') x.deleteProperty(NS, 'subject'); else { var cur = arr(x, 'subject'); for (var c = 0; c < cur.length; c++) have[cur[c]] = 1; }
      for (var k = 0; k < S.keywords.length; k++) if (!have[S.keywords[k]]) { x.appendArrayItem(NS, 'subject', S.keywords[k], 0, XMPConst.ARRAY_IS_UNORDERED); have[S.keywords[k]] = 1; }
    }
    if (xf.canPutXMP(x)) { xf.putXMP(x); xf.closeFile(XMPConst.CLOSE_UPDATE_SAFELY); ok++; }
    else { xf.closeFile(); failed.push(fs[i] + ': this file type cannot hold XMP'); }
  } catch (e) { failed.push(fs[i] + ': ' + e); }
}
return { updated: ok, failed: failed };`;
        return text({ via: host, ...(await runJSX(host, jsx, 600000)) });
      } catch (e) {
        return errText(e);
      }
    }
  );
}
