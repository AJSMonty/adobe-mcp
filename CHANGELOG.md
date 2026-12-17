# Changelog

## 1.5.2
- Credits: Dian Maritz is credited for the production tools, with Derrin Byrne.
- The companion After Effects bridge setting is now generic: set `ADOBE_MCP_AE_COMPANION` to its CEP extension id.
- The release keeps publishing the other packages if one package fails.

## 1.5.1
- Two more single-app editions on npm: `adobe-indesign-mcp` (InDesign) and `media-encoder-mcp` (Media Encoder, with the Premiere Pro tools it works through). Same code as the full package, with only that app's tools switched on.
- Single-app editions that need the MCP Bridge panel now show the one-line install in their README.

## 1.5.0
- **After Effects connects by itself.** The MCP Bridge panel now also runs inside After Effects and starts when AE opens. Scripts go through it, so there's no "Allow Scripts to Write Files" setting to switch on and no macOS Automation prompt. Without the panel, the old route still works.
- **Premiere connects by itself too:** the panel starts when Premiere opens, and a script error now comes back straight away instead of after a timeout.
- **Set up from the chat:** `adobe_setup_check`, `adobe_install_panel`, `adobe_whats_new`, and a "Set up Adobe for Claude" prompt.
- **Works alongside another After Effects bridge:** name its extension in `ADOBE_MCP_AE_COMPANION` and, when it's installed, the four basic After Effects tools it covers step aside.
- **28 production tools**, contributed by Dian Maritz with Derrin Byrne: InDesign, Animate, Media Encoder, Premiere editing (clips, markers, captions, MOGRTs, relink), After Effects templates and versions from a spreadsheet, Photoshop mockups and batch export, Illustrator data merge and palette recolour, batch rename and metadata.
- After the install, run `npx -y @ajsmonty/adobe-mcp install` once more (or `adobe_install_panel`) and restart Premiere / After Effects to get the new panel.

## 1.3.0
- Windows support: Photoshop and Illustrator over COM, After Effects via `AfterFX.exe`, Premiere's panel, Blender and Substance.
- `doctor` and `install` commands, single-app packages, a Claude Code plugin, opt-in telemetry and tag-driven releases.

## 1.2.0
- Blender and Substance 3D Painter bridges, the cinematic creature pipeline and free CC0 texture libraries.

## 1.1.2
- First public release for macOS.
