---
description: Check the adobe-mcp setup (Adobe apps, permissions, Premiere panel, Blender, Substance) and fix what it finds
allowed-tools: Bash(npx -y @ajsmonty/adobe-mcp doctor:*), Bash(npx -y @ajsmonty/adobe-mcp install:*)
---

Run `npx -y @ajsmonty/adobe-mcp doctor --live $ARGUMENTS` and read its output.

For every `[FAIL]` line, explain the problem in plain words and the fix shown under it (`→`).
If the fix is `npx -y @ajsmonty/adobe-mcp install`, offer to run it, and run it only if the user agrees.
Fixes inside an Adobe app (preferences, opening a panel) are for the user to do; give the exact menu path.
End with one line saying whether everything the user needs is ready.
