# adobe-mcp roadmap

## Shipped
- **Core**: multi-bridge architecture — osascript/ExtendScript (AE, PS, AI) on macOS; COM (PS, AI) and AfterFX.exe -r (AE) on Windows; CEP command-file panel (Premiere) on both.
- **Setup**: `doctor` (incl. `--live` round trips) and `install` (Premiere panel, PlayerDebugMode, client configs); single-app npm editions; Claude Code plugin + skill; tag-driven releases (npm, .mcpb, MCP registry).
- **AE**: run_extendscript, get_state, save_frame, render_comp (Render Queue).
- **Photoshop**: run_extendscript, get_state (layer tree), save_preview, export (png/jpg/layered psd), run_action.
- **Illustrator**: run_extendscript, get_state (artboards/layers), save_preview, export (svg/png/pdf/layered ai).
- **Premiere**: run_extendscript, get_state (bins/sequences/clips), import_media, import_ae_comp (Dynamic Link), save_frame, export_sequence (.epr presets) — via mcp-bridge CEP panel.
- **Character Animator**: ch_build_puppet (rig-ready PSD via PS, full auto-rig taxonomy), ch_taxonomy.
- **Blender**: run_python (live add-on / headless), get_state, render_frame, render_animation; creature-walk cinematic library script.
- **Substance 3D Painter**: run_python (remote scripting), get_state, bake_mesh_maps, export_textures; creature skin look-dev script.
- **Texture libraries**: texture_search / texture_download (Poly Haven + ambientCG, CC0, cached), blender_apply_texture, blender_set_hdri.
- **VFX pipeline**: vfx_plan_creature_shot (physics-derived timing → Blender/Substance/AE tool calls), AE 3D composite script.
- **Production (contributed by Dian Maritz, with Derrin Byrne)**: InDesign (state, fill text, export, preview, data merge), Animate (JSFL, state, export), Media Encoder via Premiere, Premiere editing (insert/edit clips, markers, captions, MOGRTs, relink), AE templating and data-driven versions, Photoshop mockups and batch export, Illustrator data merge and palette recolour, batch rename and XMP metadata.
- **Bridges**: MCP Bridge panel for Premiere Pro and After Effects, starting with the app (no AE scripting preference or Automation prompt); setup tools and a guided prompt inside the chat; steps aside for a companion After Effects bridge (`ADOBE_MCP_AE_COMPANION`) when one is installed.
- **Workflow**: shared asset registry (workflow_assets), layered handoffs (handoff_import_to_ae, handoff_place_in_ps), per-app script libraries (list_scripts / run_script).

## Next
1. **Windows field testing** of the COM / AfterFX bridges across app versions; a signed Premiere panel (ZXP) so PlayerDebugMode is no longer needed.
2. **Audition** (reuse the CEP panel bridge): VO cleanup, loudness normalization.
3. **Character Animator MIDI triggers**: virtual MIDI device to fire CH behaviors programmatically.
4. **Pipelines**: named multi-app recipes (brand promo, puppet show, deliverable matrix).
5. **3D**: armature retargeting for the creature walk (drive rig bones, not just proxies); Substance 3D Stager / Designer via the Python bridge (Dimension has no API — file-based shim only).

## Known constraints
- Windows bridges are CI-tested up to the app boundary; they need confirmation on real Windows installs. AE on Windows must already be open (AfterFX.exe -r).
- Premiere panel requires PlayerDebugMode=1 (unsigned) and the panel open.
- Character Animator & Dimension have no scripting APIs — integrate around them.
- Modal dialogs in any app block the bridge (timeout) until dismissed.
