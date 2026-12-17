# adobe-mcp: AI automation for After Effects, Photoshop, Illustrator, Premiere Pro, Blender & Substance Painter

[![npm](https://img.shields.io/npm/v/@ajsmonty/adobe-mcp.svg)](https://www.npmjs.com/package/@ajsmonty/adobe-mcp)
[![npm downloads](https://img.shields.io/npm/dm/@ajsmonty/adobe-mcp.svg)](https://www.npmjs.com/package/@ajsmonty/adobe-mcp)
[![platform](https://img.shields.io/badge/platform-macOS%20%7C%20Windows-lightgrey.svg)](#platform-support)
[![MCP](https://img.shields.io/badge/MCP-stdio%20server-5fd3c6.svg)](https://modelcontextprotocol.io/)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

One MCP server that lets Claude, Cursor or any MCP client work inside **After Effects, Photoshop,
Illustrator, Premiere Pro and Character Animator**, plus **Blender** and **Substance 3D Painter**, on
**macOS and Windows**, plus InDesign, Media Encoder and Animate for layout and delivery. 72 tools, full scripting access in every app, inline previews so the model
can see its work, and hand-offs that move assets from one app to the next.

```bash
npx -y @ajsmonty/adobe-mcp install --client claude-desktop   # or cursor, windsurf, claude-code
```

## Why it's different

- **One server for the whole pipeline.** Most Adobe MCP servers cover a single app. This one carries
  a shot from Illustrator vectors to a Photoshop puppet, an After Effects comp, a Premiere edit and a
  Blender/Substance 3D pass, with a shared asset registry so each app picks up where the last stopped.
- **Apps nobody else covers.** Character Animator puppets (full auto-rig taxonomy, 14 visemes),
  Blender (live or headless) and Substance 3D Painter (bake + PBR export).
- **It learns.** A knowledge base of real scripting gotchas is attached to every failed script
  automatically, and agents add new lessons as they solve them.
- **It looks before it moves on.** Preview tools return images inline, so the model checks each
  step visually instead of guessing.
- **Free CC0 assets built in.** Search and download Poly Haven / ambientCG textures and HDRIs and wire
  them into Blender materials in one call.

## Supported apps

| App | Tools | How it connects (macOS) | How it connects (Windows) |
|---|---|---|---|
| After Effects | `ae_*` (7) | MCP Bridge panel, or AppleScript `DoScript` | MCP Bridge panel, or `AfterFX.exe -r` |
| Photoshop | `ps_*` (7) | AppleScript `do javascript` | COM `DoJavaScriptFile` |
| Illustrator | `ai_*` (6) | AppleScript `do javascript` | COM `DoJavaScriptFile` |
| InDesign | `id_*` (6) | AppleScript `do script` | COM `DoScript` |
| Premiere Pro | `ppro_*` (12) | MCP Bridge CEP panel | MCP Bridge CEP panel |
| Media Encoder | `ame_*` (3) | through Premiere's encoder | through Premiere's encoder |
| Animate | `an_*` (3) | `.jsfl` opened in Animate | `.jsfl` passed to `Animate.exe` |
| Files | `assets_*` (3) | batch rename, XMP metadata via an open Adobe app | same |
| Character Animator | `ch_*` (2) | puppet PSDs via Photoshop | puppet PSDs via Photoshop |
| Blender | `blender_*` (6) | Python add-on socket or headless | Python add-on socket or headless |
| Substance 3D Painter | `substance_*` (4) | remote scripting (HTTP) | remote scripting (HTTP) |
| Poly Haven / ambientCG | `texture_*` (2) | HTTPS | HTTPS |

Only need one app? There are single-app editions with the same code:
[`adobe-after-effects-mcp`](https://www.npmjs.com/package/adobe-after-effects-mcp),
[`photoshop-mcp`](https://www.npmjs.com/package/photoshop-mcp),
[`illustrator-mcp`](https://www.npmjs.com/package/illustrator-mcp),
[`character-animator-mcp`](https://www.npmjs.com/package/character-animator-mcp),
[`substance-painter-mcp`](https://www.npmjs.com/package/substance-painter-mcp),
[`adobe-indesign-mcp`](https://www.npmjs.com/package/adobe-indesign-mcp),
[`media-encoder-mcp`](https://www.npmjs.com/package/media-encoder-mcp).
Or limit this package with `ADOBE_MCP_APPS=ae,ps` (keeps the tool list short for the model).

## Try saying

- *"Create a 1920x1080 comp called Promo with a headline that slides in, then show me frame 30."*
- *"Turn the open photo into blueprint line art on a dark blue background and show me a preview."*
- *"Export every artboard in the Illustrator file as SVG, then bring the logo into After Effects as a layered comp."*
- *"Build a Character Animator puppet PSD for a cartoon fox with blinking eyes and all 14 visemes."*
- *"Import the AE comp into my Premiere sequence, reframe it vertical for Reels and export an H.264."*
- *"Plan a shot of a photo-real dinosaur walking past the camera, texture it with a free scale material and composite it over my plate."*

## Install

You need the Adobe apps you want to drive (and/or Blender, Substance 3D Painter). For Premiere Pro
and After Effects, run `npx -y @ajsmonty/adobe-mcp install` once (or ask Claude to "set up Adobe",
which uses the `adobe_install_panel` tool): it adds the MCP Bridge panel, which then starts by itself
whenever those apps open.

### Claude Desktop: one click (no Node needed)

Download `adobe-mcp-x.y.z.mcpb` from [Releases](https://github.com/AJSMonty/adobe-mcp/releases) and
double-click it (or drag it onto Settings → Extensions). Works on macOS and Windows.

**Upgrading?** Uninstall the old version first (Settings → Extensions → Adobe Creative Cloud → Uninstall):
in-place installs can leave stale files behind.

### Claude Code plugin

```
/plugin marketplace add AJSMonty/adobe-mcp
/plugin install adobe-mcp@adobe-mcp
```

Adds the server, a skill with the working rules, and `/adobe-doctor`. The skill alone also installs
with `npx skills add AJSMonty/adobe-mcp`.

### Any MCP client: one command

Node 18+ installed system-wide ([nodejs.org](https://nodejs.org); on macOS GUI apps often cannot see
nvm-managed installs):

```bash
npx -y @ajsmonty/adobe-mcp install --client claude-desktop
```

`--client` accepts `claude-desktop`, `cursor`, `windsurf` or `claude-code`. If Premiere Pro is
installed it also sets up the Premiere panel (below). Add `--apps ae,ps` to register only some apps, `--no-panel` to skip the panel,
`--dry-run` to see what it would change. Existing configs are merged, with a `.bak` copy kept.

### Any MCP client: by hand

It's a standard stdio server. macOS/Linux config:

```json
{
  "mcpServers": {
    "adobe": { "command": "npx", "args": ["-y", "@ajsmonty/adobe-mcp"] }
  }
}
```

Windows: GUI apps can't start `npx` directly, so go through `cmd`:

```json
{
  "mcpServers": {
    "adobe": { "command": "cmd", "args": ["/c", "npx", "-y", "@ajsmonty/adobe-mcp"] }
  }
}
```

| Client | Where the config goes |
|---|---|
| Claude Code | `claude mcp add --scope user adobe -- npx -y @ajsmonty/adobe-mcp` (Windows: `... -- cmd /c npx -y @ajsmonty/adobe-mcp`) |
| Claude Desktop | Settings → Developer → Edit Config (`claude_desktop_config.json`), then fully quit and reopen |
| Cursor | `~/.cursor/mcp.json` or `.cursor/mcp.json`; use Agent mode |
| VS Code (Copilot agent mode) | `.vscode/mcp.json`: `{"servers": {"adobe": {"type": "stdio", "command": "npx", "args": ["-y", "@ajsmonty/adobe-mcp"]}}}` |
| Windsurf | `~/.codeium/windsurf/mcp_config.json` |
| Anything else | run `npx -y @ajsmonty/adobe-mcp` over stdio |

### From source (contributors)

```bash
git clone https://github.com/AJSMonty/adobe-mcp.git && cd adobe-mcp && npm install && npm test
# point your client at: node /path/to/adobe-mcp/server.mjs
```

## Set up each app

| App | One-time setup |
|---|---|
| After Effects | Install the MCP Bridge panel (above) and restart AE: scripts then go through it, with no preference to change and no Automation prompt. Without the panel, turn on Preferences → Scripting & Expressions → "Allow Scripts to Write Files and Access Network". AE must be open with a project (the empty default is fine). |
| Photoshop, Illustrator, InDesign | Nothing. macOS asks for Automation permission on first use: click Allow. |
| Media Encoder | Nothing extra: the `ame_*` tools hand work to Media Encoder through Premiere Pro, so Premiere (and its panel) must be open. |
| Animate | Nothing. Animate must be open with no dialog showing. |
| Premiere Pro | Install the MCP Bridge panel (above) and restart Premiere: it starts by itself from then on (or open Window → Extensions → MCP Bridge). |
| Character Animator | Nothing: puppets are built in Photoshop, then opened in Character Animator. |
| Blender | Background mode works out of the box. For live mode, install `bridges/blender/adobe_mcp_bridge.py` as an add-on. |
| Substance 3D Painter | Start it with `--enable-remote-scripting` (see the 3D section). |

### Check everything with `doctor`

```bash
npx -y @ajsmonty/adobe-mcp doctor          # what's installed, running and configured
npx -y @ajsmonty/adobe-mcp doctor --live   # also runs a one-line script in each open app
```

It checks Node, the workspace folder, every Adobe app, the MCP Bridge panel (installed, up to date,
running in Premiere and After Effects) and `PlayerDebugMode`, AE's scripting preference when the
panel isn't running, COM availability on Windows, any companion After Effects bridge, Blender and Substance, and
prints the fix for anything that fails. `--json` gives machine-readable output.

**From inside the chat:** the same checks are the `adobe_setup_check` tool, the installer is
`adobe_install_panel`, and the `setup_adobe` prompt ("Set up Adobe for Claude") walks through both.
`adobe_whats_new` shows the release notes.

### Using another After Effects bridge alongside

If you also use a separate After Effects bridge extension, set `ADOBE_MCP_AE_COMPANION` to its CEP
extension id (for example `com.example.ae-bridge`). When that extension is installed, adobe-mcp hides
the four basic After Effects tools it covers (`ae_run_extendscript`, `ae_get_state`, `ae_save_frame`,
`ae_render_comp`) so Claude has one obvious choice; its other After Effects tools stay. adobe-mcp only
checks whether the extension is installed and never talks to it.

## Tools

| Tool | What it does |
|---|---|
| `ae_run_extendscript` | Run any ExtendScript in After Effects; `return <value>` comes back as JSON. Undo-grouped. |
| `ae_get_state` | Project tree (comps, footage, folders), or one comp's layers in detail. |
| `ae_save_frame` | Render one comp frame and return it inline. |
| `ae_render_comp` | Queue a comp in the Render Queue and render it to disk. |
| `ps_run_extendscript` | Run any ExtendScript in Photoshop. |
| `ps_get_state` | Open documents and the active document's full layer tree. |
| `ps_save_preview` | Flattened PNG preview of the active document, inline. |
| `ps_export` | Export the active document to PNG, JPG or layered PSD. |
| `ps_run_action` | Play a recorded action from an action set. |
| `ai_run_extendscript` | Run any ExtendScript in Illustrator. |
| `ai_get_state` | Artboards, layers with item counts, text frames. |
| `ai_save_preview` | PNG preview of an artboard, inline. |
| `ai_export` | Export to SVG, PNG or PDF, or save a layered `.ai` for After Effects. |
| `ppro_run_extendscript` | Run ExtendScript in Premiere via the MCP Bridge panel. |
| `ppro_get_state` | Project, bins, sequences with track and clip inventory. |
| `ppro_import_media` | Import files into the project or a named bin. |
| `ppro_import_ae_comp` | Dynamic-Link After Effects comps into the project (no intermediate render). |
| `ppro_save_frame` | Render one frame of the active sequence, inline. |
| `ppro_export_sequence` | Render the active sequence with an `.epr` preset (Match Source H.264 by default). |
| `ch_taxonomy` | The layer naming Character Animator auto-rigs from. |
| `ch_build_puppet` | Build a rig-ready puppet PSD in Photoshop (head, brows, eyes, 14 visemes, limbs). |
| `blender_run_python` | Run `bpy` code live in Blender or in a headless Blender. |
| `blender_get_state` | Scene summary: frames, fps, engine, camera, passes, objects. |
| `blender_render_frame` | Render a preview frame through the scene camera, inline. |
| `blender_render_animation` | Render the frame range with the scene's output settings. |
| `blender_apply_texture` | Build a PBR material from a library asset or local maps and assign it. |
| `blender_set_hdri` | Light the scene with a library or local HDRI. |
| `substance_run_python` | Run Python in Substance 3D Painter. |
| `substance_get_state` | Texture sets, resolutions, stacks, channels, layers. |
| `substance_bake_mesh_maps` | Bake mesh maps (normal, AO, curvature, ...). |
| `substance_export_textures` | Export PBR maps with a preset. |
| `texture_search` | Search Poly Haven and ambientCG (CC0) for textures or HDRIs. |
| `texture_download` | Download an asset at 1k–8k into a local cache with normalised map names. |
| `vfx_plan_creature_shot` | Turn a creature-shot brief into physics-based timing and the ordered tool calls. |
| `workflow_assets` | The shared cross-app asset registry. |
| `handoff_import_to_ae` | Import a file into AE (layered PSD/AI become comps). |
| `handoff_place_in_ps` | Place an image or vector file as a layer in Photoshop. |
| `list_scripts` | List the per-app script library with descriptions. |
| `run_script` | Run a library script in its app, with parameters. |
| `knowledge_search` | Search the scripting lessons and gotchas. |
| `knowledge_add` | Record a new lesson so future sessions benefit. |

**Production tools** (templates, versions, delivery):

| Tool | What it does |
|---|---|
| `ae_template_fill` | Set text and swap footage/image layers in a template comp by layer name, optionally on a copy. |
| `ae_versions_from_data` | One version of a template comp per spreadsheet row (prices, regions, stores), optionally rendered. |
| `ae_queue_render` | Queue comps with chosen render and output templates; render now or hand to Media Encoder. |
| `ps_replace_smart_object` | Drop artwork into mockup smart objects by layer name and save the result. |
| `ps_batch_export` | Every size in one go: cover/contain/width/height fits, PNG/JPG/TIF. |
| `ai_data_merge` | Price cards, shelf talkers and signage from a spreadsheet and an Illustrator template. |
| `ai_recolor_to_palette` | Map every colour to the nearest brand colour (dry run by default). |
| `id_run_extendscript`, `id_get_state` | Script InDesign; pages, frames, styles, links, missing fonts, merge fields. |
| `id_fill_text`, `id_export`, `id_save_preview` | Fill named frames; export PDF (named preset)/PNG/JPG; inline page preview. |
| `id_data_merge` | Run InDesign's Data Merge on a template with a CSV and export the PDF. |
| `ppro_insert_clip`, `ppro_edit_clip` | Put clips on a track (overwrite or ripple insert, source in/out); trim, move, remove, rename, enable. |
| `ppro_add_markers`, `ppro_import_captions` | Sequence markers; caption tracks from `.srt`. |
| `ppro_add_mogrt`, `ppro_relink_media` | Place a `.mogrt` and fill its fields; find and relink offline media (dry run by default). |
| `ame_queue_sequence`, `ame_encode_files`, `ame_list_presets` | Encode in Media Encoder with a named or `.epr` preset while Premiere stays free. |
| `an_run_jsfl`, `an_get_state`, `an_export` | Script Animate; document state; PNG sequence/frame, video or Publish. |
| `assets_batch_rename` | Bridge-style batch rename with `{name}`, `{n:3}`, `{parent}`, `{date}` tokens and regex replace. |
| `assets_read_metadata`, `assets_write_metadata` | Read and set title, description, keywords, creator and copyright (XMP) on many files. |

## 3D & cinematic VFX pipeline (Blender + Substance 3D Painter)

Two Python bridges extend the server beyond ExtendScript so one agent can take a shot from
blocking to final composite:

```
                  ┌──► Blender ──────────► Python (bpy): live add-on socket :9877, or headless `blender -b`
MCP client ───────┼──► Substance Painter ─► Python: remote scripting HTTP :60041 (/run.json)
                  └──► After Effects ────► ExtendScript (osascript on macOS, AfterFX.exe on Windows)
```

Free CC0 texture & HDRI libraries ([Poly Haven](https://polyhaven.com), [ambientCG](https://ambientcg.com)):
everything both publish is public domain, so it's free for commercial work with no attribution.

The downloaded folder also works as `texture_dir` for `Creature_Walk_Cinematic.py`. Set
`POLYHAVEN_API` / `AMBIENTCG_API` to point at a mirror if you need to.

Library scripts (run with `run_script`, parameters via `params`):

- `scripts/blender/Creature_Walk_Cinematic.py`: a heavy-biped walk timed from physics. Speed comes
  from the Froude number, stride from Alexander (1976), and feet stay planted with zero slide. The
  neck and tail lag 3 frames per joint, the head is gaze-stabilised and turns toward the lens, and
  the chest breathes. The camera is a handheld rig with operator lag and footfall impact shake. The
  render setup is Cycles with a 180° shutter, a shadow catcher, and beauty/shadow/mist PNG sequences
  plus a multilayer EXR. Tested headless against Blender 5.0.1 (`bpy`); it also handles the 4.x APIs.
- `scripts/substance/Creature_Skin_LookDev.py`: optional bake, then a matte "aged scales" base,
  a cavity-masked wetness layer, and glossy eye/mouth sets, all in one undo step. Optional export.
- `scripts/ae/Cinematic_3D_Composite.jsx`: imports the passes, multiplies the shadow, adds a
  precomped edge light wrap, depth haze from mist, an optional depth lens blur, CG softening, and
  grain on the CG only.

Setup:

- **Blender live mode**: Edit → Preferences → Add-ons → Install from Disk →
  `bridges/blender/adobe_mcp_bridge.py`, then enable it (listens on `127.0.0.1:9877`; override with
  `BLENDER_MCP_PORT`). **Background mode** needs no add-on; it finds `/Applications/Blender*.app`,
  `C:\Program Files\Blender Foundation\Blender *\blender.exe` or `blender` on `PATH` (override with `BLENDER_PATH`).
- **Substance 3D Painter**: launch with remote scripting enabled (port override: `SUBSTANCE_PAINTER_PORT`).
  macOS: `open -a "Adobe Substance 3D Painter" --args --enable-remote-scripting`.
  Windows: run `"Adobe Substance 3D Painter.exe" --enable-remote-scripting` from its install folder
  (or add the flag to a desktop shortcut).
- Both bridges are local-only and unauthenticated: anything on the machine that can reach the
  port can run Python in the app. Disable the Blender add-on or quit Painter when you're done.

## Knowledge system (the server learns as it goes)

The server ships with a curated knowledge base (`knowledge/lessons.jsonl`) seeded from real
production sessions — matchName gotchas, API quirks, parameter-type traps, and techniques
(blueprint line extraction, seamless wind loops, QE transitions, Auto Reframe...).

Three mechanisms keep it useful and growing:

1. **Auto-surfaced gotchas** — every failed `*_run_extendscript` call is matched against the
   lesson keywords; hits are appended to the error message the client sees (e.g. hit
   `Illegal Parameter type` in Premiere and the fix for `autoReframeSequence`'s string preset
   arrives with the error). Failures are also logged to `$WORKSPACE/error-log.jsonl` as raw
   material for new lessons.
2. **`knowledge_search` / `knowledge_add` tools** — agents consult lessons before attempting
   unusual scripting, and record new gotchas when they solve one that wasn't auto-suggested.
   Runtime lessons persist to `$WORKSPACE/learned.jsonl` (survives repo updates, per-install).
3. **Server instructions + tool descriptions** — the highest-value rules (explicit document
   targeting, visual verification, render-timeout handling, ES3 limits) are baked into the MCP
   instructions and the per-tool descriptions, so a fresh install starts smart.

The `scripts/` per-app libraries are the executable side of the same idea — distilled,
reusable skills (`list_scripts` / `run_script`): blueprint line extraction (PS), seamless
wind loops and kinetic typography rigs (AE), one-call vertical Auto Reframe (Premiere).

## ExtendScript gotchas (learned the hard way)

- ExtendScript is **ES3**: no arrow functions, template literals, `let`/`const`, `JSON`, `Array.map`.
- Collections (`project.items`, `comp.layers`, property groups) are **1-indexed**.
- Address effect params by **matchName** (`"ADBE Glo2-0002"`), not display name — display names collide.
- A `.property()` miss throws a **native error whose own stringification throws** — wrap `e.toString()` in its own try/catch or your error handler dies too.
- Text layers auto-rename to their source text — rename them if you need stable lookups.
- Cameras: Point of Interest lives in the **Anchor Point** slot (`ADBE Anchor Point`).
- Spatial properties need **1-element** ease arrays in `setTemporalEaseAtKey`, regardless of dimensions.
- Parenting a child to a rotated layer bakes compensation into the child's transform — zero the child's rotation *after* parenting if it should inherit orientation.
- Grid effect: set **Size From** (`ADBE Grid-0002 = 3`) before animating the anchor, or your "scroll" resizes cells instead.

## Script library ("skills")

Per-app scripts live in `scripts/<app>/` (`ae`, `ps`, `ppro`, `blender`, `substance`). `list_scripts`
shows them with the descriptions from their header comments and `run_script` runs one in its app.
Drop your own `.jsx` / `.jsxbin` / `.py` files in to extend it.

- **Action scripts** (operate on the current selection, no UI) run headlessly: set the selection
  first with `*_run_extendscript`.
- **ScriptUI panel scripts** open their palette in the app for a human to click.

> ⚠️ `scripts/` may hold third-party or purchased tools. Keep your fork **private** unless you're
> allowed to redistribute them, or add those files to `.gitignore`.

## Platform support

| | macOS | Windows |
|---|---|---|
| After Effects, Photoshop, Illustrator, InDesign | ✅ | ✅ |
| Premiere Pro (CEP panel), Media Encoder (via Premiere) | ✅ | ✅ |
| Animate | ✅ | ✅ |
| Character Animator (via Photoshop) | ✅ | ✅ |
| Blender, Substance 3D Painter, texture libraries | ✅ | ✅ |
| Inline previews downscaled | `sips` | Windows PowerShell + System.Drawing |

Windows notes:

- After Effects has no COM server, so the bridge hands scripts to the running AE with
  `AfterFX.exe -r`. AE must already be open. Set `AE_EXE` if it's not under `Program Files\Adobe`.
- Photoshop and Illustrator use COM through Windows Script Host (`cscript.exe`). Pin a version with
  `PS_COM_PROGID` / `AI_COM_PROGID` (e.g. `Photoshop.Application.200`) if several are installed.
- Run the Adobe apps and your MCP client at the same privilege level (both normal, or both as
  administrator), or COM refuses with "Access denied".

On Linux the server still starts, and the Blender and texture tools work; the Adobe tools explain
that they need macOS or Windows.

## Troubleshooting

Run `npx -y @ajsmonty/adobe-mcp doctor --live` first. Common cases:

| Symptom | Fix |
|---|---|
| "no result file appeared" from AE | Install the MCP Bridge panel and restart AE (recommended), or turn on "Allow Scripts to Write Files and Access Network". |
| Timeouts | The app is showing a modal dialog: dismiss it. Long renders: raise `timeout_seconds`, and check the output file before re-running. |
| macOS: "not authorized" / -1743 | System Settings → Privacy & Security → Automation → allow your MCP client to control the app. Each new client (Cursor, a different terminal) asks once. |
| Windows: `COM_CREATE_FAILED 0x800401f3` | The app isn't registered for COM: open it once normally, or set `PS_COM_PROGID` / `AI_COM_PROGID`. |
| Windows: `0x80070005` Access denied | Run the Adobe app and the MCP client at the same privilege level. |
| "MCP Bridge panel is not running" | `npx -y @ajsmonty/adobe-mcp install`, restart Premiere / After Effects. If it still doesn't start by itself, open Window → Extensions → MCP Bridge. |
| Client shows no tools (Windows) | Use `"command": "cmd", "args": ["/c", "npx", ...]` in the config. |
| Client shows no tools (macOS, nvm) | GUI apps can't see nvm's Node; install Node from nodejs.org or Homebrew. |

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `ADOBE_MCP_APPS` | all | Comma list of tool sets: `ae, ps, ai, id, ppro (includes Media Encoder), an, ch, blender, substance, textures, vfx, files`. Names like `indesign`, `animate` or `media-encoder` work too. |
| `ADOBE_MCP_WORKSPACE` | `~/AdobeMCP` | Rendered assets, asset registry, learned lessons. |
| `AE_APP_NAME`, `PS_APP_NAME`, `AI_APP_NAME`, `ID_APP_NAME`, `PPRO_APP_NAME`, `AN_APP_NAME` | newest installed | macOS app names, e.g. `Adobe After Effects 2025`. |
| `AE_EXE` | newest `AfterFX.exe` | Windows path to After Effects. |
| `PS_COM_PROGID`, `AI_COM_PROGID`, `ID_COM_PROGID` | `Photoshop.Application`, `Illustrator.Application`, `InDesign.Application` | Windows COM ProgIDs. |
| `AN_EXE` (Windows), `AN_APP_PATH` (macOS) | newest installed | Where Animate is. |
| `BLENDER_PATH`, `BLENDER_MCP_PORT` | auto, `9877` | Blender executable, live add-on port. |
| `SUBSTANCE_PAINTER_PORT` | `60041` | Substance remote-scripting port. |
| `ADOBE_MCP_AE_ROUTE` | panel when running | `script` forces After Effects onto AppleScript / `AfterFX.exe` even when the panel is up. |
| `ADOBE_MCP_AE_COMPANION` | unset | CEP extension id of a companion After Effects bridge; when it is installed, the four basic AE tools step aside. |
| `ADOBE_MCP_TELEMETRY`, `ADOBE_MCP_TELEMETRY_URL` | off | Opt-in anonymous usage counts (see below). |

## Real limits

- These are scripting bridges into desktop apps. The app must be installed, and usually open.
- A modal dialog in any app blocks its bridge until someone dismisses it.
- The MCP Bridge panel is unsigned, which is why `PlayerDebugMode` is needed. It talks to the server
  only through files in `~/AdobeMCP/ppro-bridge` and `~/AdobeMCP/ae-bridge`: no network port.
- Character Animator has no scripting API: puppets are authored in Photoshop around it.
- The Blender add-on and Substance remote scripting listen on localhost without authentication.
  Read [SECURITY.md](SECURITY.md).

## Privacy and telemetry

Nothing is sent anywhere by default. If you set `ADOBE_MCP_TELEMETRY=1` *and* an endpoint
(`ADOBE_MCP_TELEMETRY_URL`), the server posts at most once a day: a random install id, the version,
OS and Node version, the enabled apps, and per-tool call and error counts. It never sends scripts,
file paths, project names, arguments, results or error text. The only other network traffic is the
texture library APIs, when you call those tools.

## Smoke test

With After Effects open, ask: *"Use ae_get_state to show me what's in my project, then create a
1920x1080 comp called 'Test' with a headline text layer and show me a frame."*

## Contributing & governance

PRs welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). `npm test` runs the server end to end over stdio
on macOS, Windows and Linux in CI. All merges to `main` and `dev` need maintainer approval (branch
protection + CODEOWNERS). Lessons for the knowledge base are the easiest high-value contribution.
Read [SECURITY.md](SECURITY.md) before installing: this server runs scripts in your apps by design.

Releases are automatic: bump the version in `package.json`, `manifest.json`, `server.json` and
`.claude-plugin/*` in your PR (CI checks they agree) and merge it. Any merge to `main` whose version
has no GitHub release yet publishes the npm packages, the `.mcpb` bundle and the MCP registry entry.
Merges without a version bump publish nothing. To retry a release, run the **release** workflow
from the Actions tab.

## Credits

Created by [AJ Montgomery](https://github.com/AJSMonty). The InDesign, Animate, Media Encoder, Premiere
editing, After Effects templating, Photoshop/Illustrator production and file tools were contributed
by **[Dian Maritz](https://github.com/DianMaritz)**, with Derrin Byrne.

## License

[MIT](LICENSE)
