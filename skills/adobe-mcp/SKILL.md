---
name: adobe-mcp
description: Working rules for driving Adobe After Effects, Photoshop, Illustrator, Premiere Pro, Character Animator, Blender and Substance 3D Painter through the adobe-mcp server (ae_*, ps_*, ai_*, ppro_*, ch_*, blender_*, substance_*, texture_* tools). Use whenever a task touches motion graphics, compositing, photo or vector editing, video editing, puppets, 3D look-dev or PBR texturing in those apps.
---

# Driving Adobe apps, Blender and Substance with adobe-mcp

The `adobe` MCP server runs scripts inside the user's real, open apps. Treat it like working in
someone's live project: look first, change in small steps, and check your work visually.

## Before you start

- If tools are missing or every call fails, call `adobe_setup_check` (or run
  `npx -y @ajsmonty/adobe-mcp doctor --live`, or the `/adobe-doctor` command) and fix what it reports
  before writing scripts. `adobe_install_panel` installs the Premiere / After Effects panel; ask first.
- Read state before writing: `ae_get_state`, `ps_get_state`, `ai_get_state`, `ppro_get_state`,
  `blender_get_state`, `substance_get_state`.
- `knowledge_search` before anything unusual. Failed scripts automatically come back with matching
  lessons; when you solve a new gotcha, record it with `knowledge_add`.
- Prefer a ready-made library script (`list_scripts` / `run_script`) over writing one from scratch.

## Working rules

1. **Target documents explicitly.** In Photoshop and Illustrator the active document can change
   between calls: start scripts with `app.activeDocument = app.documents.getByName("…")`. Exports act
   on the active document.
2. **Verify visually after each meaningful change** with `ae_save_frame`, `ps_save_preview`,
   `ai_save_preview`, `ppro_save_frame` or `blender_render_frame`. They return an image you can see.
3. **A render timeout is not a failed render.** Check the output file (size stable, right duration)
   before re-running `ae_render_comp` or an export.
4. **ExtendScript is ES3.** No `let`/`const`, arrow functions, template literals, `JSON` or
   `Array.map`. AE collections are 1-indexed. Address effect properties by matchName.
5. **Python apps** (`blender_*`, `substance_*`): code runs as a module body; assign `result` to return
   data. Guard lookups. Painter bakes are asynchronous: never block its main thread waiting.
6. **Physically plausible animation:** metres and seconds at the real frame rate; plan creature
   shots with `vfx_plan_creature_shot`; plant feet with zero slide; 180° shutter.
7. **Free CC0 assets first:** `texture_search` / `texture_download` (Poly Haven, ambientCG), then
   `blender_apply_texture` and `blender_set_hdri`.

## Moving work between apps

- `workflow_assets` lists everything rendered or exported so far (paths, app, kind).
- `handoff_import_to_ae` brings a layered PSD/AI into After Effects as a composition.
- `handoff_place_in_ps` places a file into the active Photoshop document.
- `ppro_import_ae_comp` Dynamic-Links an AE comp into Premiere.
- `ch_build_puppet` writes a rig-ready Character Animator PSD through Photoshop.

## Platform notes

- macOS: the first call per app asks for Automation permission; the user must click Allow.
- Windows: Photoshop and Illustrator are reached over COM, After Effects through `AfterFX.exe -r`
  (AE must already be open). The Adobe app and the MCP client must run at the same privilege level.
- Premiere needs the MCP Bridge panel, and After Effects works best with it; it starts by itself when
  the app opens once installed (`adobe_install_panel` or `npx -y @ajsmonty/adobe-mcp install`).
- For templates and versions, prefer `ae_template_fill` / `ae_versions_from_data`, `ai_data_merge`,
  `id_data_merge` and `ps_replace_smart_object` over hand-written scripts.
- These tools run code with the user's permissions inside their apps. Do not delete or overwrite
  their files or projects without asking.
