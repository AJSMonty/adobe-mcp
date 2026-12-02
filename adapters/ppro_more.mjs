// Premiere Pro: editing tools + Adobe Media Encoder (driven through Premiere's encoder API).
// Ported from the Barrows line of adobe-mcp (contributions by Derrin Byrne).
import { z } from "zod";
import path from "node:path";
import { runJSX } from "../core/bridge.mjs";
import { lit, esPath, walk, resolvePreset } from "../core/helpers.mjs";

const PP_LIB = `
function __q(s) { s = String(s); var o = '"'; for (var i = 0; i < s.length; i++) { var c = s.charAt(i), n = s.charCodeAt(i);
  if (c == '"') o += '\\\\"'; else if (c == '\\\\') o += '\\\\\\\\'; else if (c == '\\n') o += '\\\\n'; else if (c == '\\r') o += '\\\\r';
  else if (n < 32) o += ' '; else o += c; } return o + '"'; }
function norm(p) { return String(p).replace(/\\\\/g, '/').toLowerCase(); }
function getSeq(name) {
  if (!name) { if (!app.project.activeSequence) throw new Error('No active sequence. Open one or pass sequence.'); return app.project.activeSequence; }
  var names = [];
  for (var i = 0; i < app.project.sequences.numSequences; i++) { var s = app.project.sequences[i]; if (s.name === name) return s; names.push(s.name); }
  throw new Error('Sequence "' + name + '" not found. Sequences: ' + names.join(', '));
}
function walkItems(bin, fn) {
  bin = bin || app.project.rootItem;
  for (var i = 0; i < bin.children.numItems; i++) {
    var c = bin.children[i];
    if (c.type === ProjectItemType.BIN) { var r = walkItems(c, fn); if (r) return r; }
    else if (fn(c)) return c;
  }
  return null;
}
function findItem(key) {
  var k = norm(key);
  return walkItems(null, function (c) {
    if (c.name === key) return true;
    try { return c.getMediaPath && norm(c.getMediaPath()) === k; } catch (e) { return false; }
  });
}
function itemFor(key) {
  var it = findItem(key);
  if (it) return it;
  var f = new File(key);
  if (!f.exists) throw new Error('No project item named "' + key + '" and no file at that path.');
  app.project.importFiles([f.fsName], true, app.project.rootItem, false);
  it = findItem(f.fsName) || findItem(decodeURI(f.name));
  if (!it) throw new Error('Imported ' + f.fsName + ' but could not find it in the project.');
  return it;
}
function T(sec) { var t = new Time(); t.seconds = sec; return t; }
function trackOf(seq, kind, n) {
  var list = kind === 'audio' ? seq.audioTracks : seq.videoTracks;
  if (n < 1 || n > list.numTracks) throw new Error(kind + ' track ' + n + ' does not exist (sequence has ' + list.numTracks + ').');
  return list[n - 1];
}
function clipList(tr) {
  var out = [];
  for (var i = 0; i < tr.clips.numItems; i++) { var c = tr.clips[i];
    out.push({ index: i + 1, name: c.name, start: Math.round(c.start.seconds * 1000) / 1000, end: Math.round(c.end.seconds * 1000) / 1000,
      in_point: Math.round(c.inPoint.seconds * 1000) / 1000, out_point: Math.round(c.outPoint.seconds * 1000) / 1000 }); }
  return out;
}
`;

const seqArg = z.string().optional().describe("Sequence name (default: the active sequence).");

export function register(server, { text, errText }) {
  server.registerTool(
    "ppro_insert_clip",
    {
      title: "Place a clip on a Premiere timeline",
      description:
        "Put a project item (by name) or a media file (by path; imported if needed) onto a sequence track at a " +
        "time, as an overwrite or a ripple insert. Optionally use only part of the source via source in/out.",
      inputSchema: {
        item: z.string().describe("Project item name or absolute media file path."),
        sequence: seqArg,
        track_kind: z.enum(["video", "audio"]).optional().describe("Default video."),
        track: z.number().int().optional().describe("1-based track number (default 1)."),
        time_seconds: z.number().describe("Where on the timeline to place it."),
        mode: z.enum(["overwrite", "insert"]).optional().describe("overwrite (default) or insert (pushes later clips right)."),
        source_in_seconds: z.number().optional(),
        source_out_seconds: z.number().optional(),
      },
    },
    async (a) => {
      try {
        const jsx = `${PP_LIB}
var seq = getSeq(${lit(a.sequence || null)}), it = itemFor(${lit(esPath(a.item))});
if (${lit(a.source_in_seconds ?? null)} !== null) it.setInPoint(${lit(a.source_in_seconds ?? 0)}, 4);
if (${lit(a.source_out_seconds ?? null)} !== null) it.setOutPoint(${lit(a.source_out_seconds ?? 0)}, 4);
var tr = trackOf(seq, ${lit(a.track_kind || "video")}, ${lit(a.track || 1)});
if (${lit(a.mode || "overwrite")} === 'insert') tr.insertClip(it, ${lit(a.time_seconds)}); else tr.overwriteClip(it, ${lit(a.time_seconds)});
return { sequence: seq.name, item: it.name, track_clips: clipList(tr) };`;
        return text(await runJSX("ppro", jsx, 120000));
      } catch (e) {
        return errText(e);
      }
    }
  );

  server.registerTool(
    "ppro_edit_clip",
    {
      title: "Trim, move, rename, disable or remove a timeline clip",
      description:
        "Edit one clip on a sequence track, found by its 1-based index on that track or by name. Actions: " +
        "set_times (timeline start/end and/or source in/out), move (shift by seconds), remove (optionally " +
        "ripple), rename, enable/disable. Returns the track's clips afterwards — call with action 'list' to see them first.",
      inputSchema: {
        sequence: seqArg,
        track_kind: z.enum(["video", "audio"]).optional(),
        track: z.number().int().optional().describe("1-based (default 1)."),
        action: z.enum(["list", "set_times", "move", "remove", "rename", "disable", "enable"]),
        clip_index: z.number().int().optional().describe("1-based index on the track."),
        clip_name: z.string().optional(),
        start_seconds: z.number().optional(),
        end_seconds: z.number().optional(),
        in_seconds: z.number().optional(),
        out_seconds: z.number().optional(),
        move_by_seconds: z.number().optional(),
        ripple: z.boolean().optional().describe("For remove: close the gap (default false)."),
        new_name: z.string().optional(),
      },
    },
    async (a) => {
      try {
        const jsx = `${PP_LIB}
var seq = getSeq(${lit(a.sequence || null)}), tr = trackOf(seq, ${lit(a.track_kind || "video")}, ${lit(a.track || 1)});
var act = ${lit(a.action)};
if (act !== 'list') {
  var c = null, idx = ${lit(a.clip_index ?? null)}, nm = ${lit(a.clip_name ?? null)};
  if (idx !== null) c = tr.clips[idx - 1];
  else if (nm !== null) for (var i = 0; i < tr.clips.numItems; i++) if (tr.clips[i].name === nm) { c = tr.clips[i]; break; }
  if (!c) throw new Error('Clip not found on that track. Clips: ' + clipList(tr).length);
  if (act === 'set_times') {
    var o = ${lit({ s: a.start_seconds ?? null, e: a.end_seconds ?? null, i: a.in_seconds ?? null, ot: a.out_seconds ?? null })};
    if (o.i !== null) c.inPoint = T(o.i); if (o.ot !== null) c.outPoint = T(o.ot);
    if (o.s !== null) c.start = T(o.s); if (o.e !== null) c.end = T(o.e);
  } else if (act === 'move') c.move(T(${lit(a.move_by_seconds ?? 0)}));
  else if (act === 'remove') c.remove(${a.ripple ? 1 : 0}, 1);
  else if (act === 'rename') c.name = ${lit(a.new_name || "")};
  else if (act === 'disable') c.disabled = true;
  else if (act === 'enable') c.disabled = false;
}
return { sequence: seq.name, track_clips: clipList(tr) };`;
        return text(await runJSX("ppro", jsx, 120000));
      } catch (e) {
        return errText(e);
      }
    }
  );

  server.registerTool(
    "ppro_add_markers",
    {
      title: "Add markers to a Premiere sequence",
      description: "Add sequence markers (time, name, comment, optional duration and colour index 0–7). Good for review notes, chapters or beat points.",
      inputSchema: {
        sequence: seqArg,
        markers: z.array(z.object({
          time_seconds: z.number(),
          name: z.string().optional(),
          comment: z.string().optional(),
          duration_seconds: z.number().optional(),
          color_index: z.number().int().min(0).max(7).optional(),
        })).min(1),
      },
    },
    async ({ sequence, markers }) => {
      try {
        const jsx = `${PP_LIB}
var seq = getSeq(${lit(sequence || null)}), ms = ${lit(markers)}, n = 0;
for (var i = 0; i < ms.length; i++) { var m = seq.markers.createMarker(ms[i].time_seconds);
  if (ms[i].name) m.name = ms[i].name; if (ms[i].comment) m.comments = ms[i].comment;
  if (ms[i].duration_seconds) m.end = ms[i].time_seconds + ms[i].duration_seconds;
  if (ms[i].color_index !== undefined && m.setColorByIndex) m.setColorByIndex(ms[i].color_index);
  n++; }
return { sequence: seq.name, added: n, total_markers: seq.markers.numMarkers };`;
        return text(await runJSX("ppro", jsx, 120000));
      } catch (e) {
        return errText(e);
      }
    }
  );

  server.registerTool(
    "ppro_import_captions",
    {
      title: "Import captions into a Premiere sequence",
      description: "Import an .srt (or other caption file) and create a caption track on the sequence from it.",
      inputSchema: {
        caption_path: z.string().describe("Absolute path to the .srt file."),
        sequence: seqArg,
        start_seconds: z.number().optional().describe("Where the captions start (default 0)."),
      },
    },
    async ({ caption_path, sequence, start_seconds }) => {
      try {
        const jsx = `${PP_LIB}
var seq = getSeq(${lit(sequence || null)}), it = itemFor(${lit(esPath(caption_path))});
var fmt = (typeof Sequence !== 'undefined' && Sequence.CAPTION_FORMAT_SUBTITLE) ? Sequence.CAPTION_FORMAT_SUBTITLE : 'Subtitle Default';
var ok = seq.createCaptionTrack(it, ${lit(start_seconds ?? 0)}, fmt);
return { sequence: seq.name, caption_item: it.name, created: !!ok };`;
        return text(await runJSX("ppro", jsx, 120000));
      } catch (e) {
        return errText(e);
      }
    }
  );

  server.registerTool(
    "ppro_add_mogrt",
    {
      title: "Add a motion graphics template (.mogrt) and set its fields",
      description:
        "Place a .mogrt on the timeline and fill its editable parameters by display name (text fields, " +
        "numbers, checkboxes). If a name doesn't match, the result lists the template's parameter names.",
      inputSchema: {
        mogrt_path: z.string().describe("Absolute path to the .mogrt file."),
        sequence: seqArg,
        time_seconds: z.number().optional().describe("Default 0."),
        video_track: z.number().int().optional().describe("1-based video track (default 2, above the main footage)."),
        fields: z.record(z.union([z.string(), z.number(), z.boolean()])).optional().describe("{ parameterDisplayName: value }"),
        duration_seconds: z.number().optional().describe("Set the clip's length."),
      },
    },
    async (a) => {
      try {
        const jsx = `${PP_LIB}
var seq = getSeq(${lit(a.sequence || null)});
var ticks = String(Math.round(${lit(a.time_seconds ?? 0)} * 254016000000));
var clip = seq.importMGT(${lit(esPath(a.mogrt_path))}, ticks, ${lit((a.video_track ?? 2) - 1)}, 0);
if (!clip) throw new Error('Premiere did not place the .mogrt (check the path and that video track ' + ${lit(a.video_track ?? 2)} + ' exists).');
if (${lit(a.duration_seconds ?? null)} !== null) clip.end = T(clip.start.seconds + ${lit(a.duration_seconds ?? 0)});
var comp = clip.getMGTComponent(), fields = ${lit(a.fields || {})}, set = [], unknown = [], names = [];
for (var i = 0; comp && i < comp.properties.numItems; i++) names.push(comp.properties[i].displayName);
for (var key in fields) {
  var p = null;
  for (var j = 0; comp && j < comp.properties.numItems; j++) if (comp.properties[j].displayName === key) { p = comp.properties[j]; break; }
  if (!p) { unknown.push(key); continue; }
  var cur = p.getValue(), val = fields[key];
  if (typeof cur === 'string' && cur.indexOf('textEditValue') >= 0) {
    val = cur.replace(/"textEditValue"\\s*:\\s*"(?:[^"\\\\]|\\\\.)*"/, '"textEditValue":' + __q(val));
  }
  p.setValue(val, true); set.push(key);
}
return { clip: clip.name, fields_set: set, unknown_fields: unknown, available_fields: names };`;
        return text(await runJSX("ppro", jsx, 120000));
      } catch (e) {
        return errText(e);
      }
    }
  );

  server.registerTool(
    "ppro_relink_media",
    {
      title: "Find and relink offline media in Premiere",
      description:
        "List offline (missing) media in the project and search a folder for files with the same names. " +
        "dry_run (default true) only reports the matches; set dry_run false to relink them.",
      inputSchema: {
        search_folder: z.string().optional().describe("Folder to search (recursively). Omit to just list offline media."),
        dry_run: z.boolean().optional(),
      },
    },
    async ({ search_folder, dry_run }) => {
      try {
        const offline = await runJSX("ppro", `${PP_LIB}
var out = [];
walkItems(null, function (c) { try { if (c.isOffline && c.isOffline()) out.push({ id: c.nodeId, name: c.name, path: c.getMediaPath() }); } catch (e) {} return false; });
return out;`, 120000);
        if (!search_folder || !offline.length) return text({ offline_count: offline.length, offline });
        const byName = new Map();
        for (const f of walk(search_folder, { maxDepth: 12, maxFiles: 200000 })) {
          const k = path.basename(f).toLowerCase();
          if (!byName.has(k)) byName.set(k, f);
        }
        const plan = offline.map((o) => {
          const base = (o.path ? o.path.split(/[\\/]/).pop() : o.name).toLowerCase();
          return { ...o, new_path: byName.get(base) || byName.get(o.name.toLowerCase()) || null };
        });
        const matched = plan.filter((p) => p.new_path);
        if (dry_run !== false || !matched.length)
          return text({ dry_run: true, offline: plan.length, matches_found: matched.length, plan, note: "Run again with dry_run: false to relink." });
        const r = await runJSX("ppro", `${PP_LIB}
var plan = ${lit(matched.map((m) => ({ id: m.id, p: esPath(m.new_path) })))}, done = [], failed = [];
for (var i = 0; i < plan.length; i++) {
  var it = walkItems(null, function (c) { return c.nodeId === plan[i].id; });
  try { if (it && it.canChangeMediaPath()) { it.changeMediaPath(new File(plan[i].p).fsName, true); done.push(it.name); } else failed.push(plan[i].p); }
  catch (e) { failed.push(plan[i].p + ': ' + e); }
}
return { relinked: done.length, failed: failed };`, 300000);
        return text({ ...r, still_missing: plan.filter((p) => !p.new_path).map((p) => p.name) });
      } catch (e) {
        return errText(e);
      }
    }
  );

  // ---------------- Adobe Media Encoder (via Premiere's encoder API) ----------------
  server.registerTool(
    "ame_queue_sequence",
    {
      title: "Send a Premiere sequence to Media Encoder",
      description:
        "Queue a sequence in Adobe Media Encoder with an encoder preset (a preset name like 'Match Source - " +
        "Adaptive High Bitrate' or a full .epr path), and optionally start encoding. Premiere stays free to keep " +
        "editing. Needs Premiere open (Media Encoder launches automatically).",
      inputSchema: {
        output_path: z.string().describe("Absolute output file path including extension, e.g. .../promo.mp4"),
        preset: z.string().optional().describe("Preset name or .epr path (default: Match Source high bitrate H.264)."),
        sequence: seqArg,
        range: z.enum(["entire", "in_out", "work_area"]).optional().describe("Default entire."),
        start: z.boolean().optional().describe("Start the Media Encoder queue now (default true)."),
      },
    },
    async (a) => {
      try {
        const preset = resolvePreset(a.preset);
        const jsx = `${PP_LIB}
var seq = getSeq(${lit(a.sequence || null)});
app.encoder.launchEncoder();
var r = ${lit(a.range || "entire")}, wa = r === 'in_out' ? app.encoder.ENCODE_IN_TO_OUT : (r === 'work_area' ? app.encoder.ENCODE_WORKAREA : app.encoder.ENCODE_ENTIRE);
var job = app.encoder.encodeSequence(seq, ${lit(esPath(a.output_path))}, ${lit(esPath(preset))}, wa, 1);
if (${lit(a.start !== false)}) app.encoder.startBatch();
return { sequence: seq.name, job_id: job, preset: ${lit(path.basename(preset))}, output: ${lit(a.output_path)}, started: ${lit(a.start !== false)} };`;
        return text(await runJSX("ppro", jsx, 180000));
      } catch (e) {
        return errText(e);
      }
    }
  );

  server.registerTool(
    "ame_encode_files",
    {
      title: "Batch-encode media files with Media Encoder",
      description:
        "Queue media files (videos, image sequences, audio) in Adobe Media Encoder with one preset — e.g. make " +
        "screen-ready H.264 versions of a folder of renders. Pass files or a folder. Needs Premiere open " +
        "(it's how Claude reaches Media Encoder).",
      inputSchema: {
        files: z.array(z.string()).optional(),
        folder: z.string().optional().describe("Encode every video file in this folder (not recursive)."),
        output_folder: z.string(),
        preset: z.string().optional().describe("Preset name or .epr path."),
        output_extension: z.string().optional().describe("Extension for outputs (default .mp4); should match the preset."),
        suffix: z.string().optional().describe("Added to each output name (default '_encoded')."),
        start: z.boolean().optional().describe("Start the queue now (default true)."),
      },
    },
    async (a) => {
      try {
        const preset = resolvePreset(a.preset);
        let files = a.files || [];
        if (a.folder)
          files = files.concat(walk(a.folder, { maxDepth: 0, filter: (f) => /\.(mov|mp4|m4v|mxf|avi|mkv|wav|aif+|mp3|gif)$/i.test(f) }));
        if (!files.length) throw new Error("No input files.");
        const ext = (a.output_extension || ".mp4").replace(/^(?!\.)/, ".");
        const jobs = files.map((f) => ({
          src: esPath(f),
          out: esPath(path.join(a.output_folder, path.basename(f, path.extname(f)) + (a.suffix ?? "_encoded") + ext)),
        }));
        const jsx = `${PP_LIB}
var jobs = ${lit(jobs)}, ids = [];
new Folder(${lit(esPath(a.output_folder))}).create();
app.encoder.launchEncoder();
for (var i = 0; i < jobs.length; i++) ids.push(app.encoder.encodeFile(jobs[i].src, jobs[i].out, ${lit(esPath(preset))}, 1));
if (${lit(a.start !== false)}) app.encoder.startBatch();
return { queued: jobs.length, job_ids: ids, preset: ${lit(path.basename(preset))}, outputs: jobs };`;
        return text(await runJSX("ppro", jsx, 180000));
      } catch (e) {
        return errText(e);
      }
    }
  );

  server.registerTool(
    "ame_list_presets",
    {
      title: "List Media Encoder presets",
      description: "List encoder presets (.epr) found in Premiere, Media Encoder and the user's custom preset folders, optionally filtered by name.",
      inputSchema: { filter: z.string().optional() },
    },
    async ({ filter }) => {
      try {
        const { findEprPresets } = await import("../core/helpers.mjs");
        const all = findEprPresets(filter || undefined);
        const uniq = [...new Map(all.map((f) => [path.basename(f, ".epr"), f])).entries()].slice(0, 200);
        return text({ count: uniq.length, presets: uniq.map(([name, p]) => ({ name, path: p })) });
      } catch (e) {
        return errText(e);
      }
    }
  );
}
