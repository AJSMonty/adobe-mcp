#!/usr/bin/env node
// Generates the single-app npm packages (photoshop-mcp, illustrator-mcp, ...) into packages/dist/.
// Each one is a few lines: it sets ADOBE_MCP_APPS and starts @ajsmonty/adobe-mcp, so there is one
// codebase and every fix ships to all of them. Run by the release workflow; safe to run locally.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const main = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const aliases = JSON.parse(fs.readFileSync(path.join(HERE, "aliases.json"), "utf8"));
const DIST = path.join(HERE, "dist");
const REPO = "https://github.com/AJSMonty/adobe-mcp";

fs.rmSync(DIST, { recursive: true, force: true });

for (const a of aliases) {
  const dir = path.join(DIST, a.name);
  fs.mkdirSync(dir, { recursive: true });

  const pkg = {
    name: a.name,
    version: main.version,
    description: `${a.app} MCP server: ${a.pitch}. AI automation from Claude, Cursor or any MCP client (macOS + Windows).`,
    type: "module",
    bin: { [a.name]: "index.mjs" },
    engines: main.engines,
    dependencies: { [main.name]: `^${main.version}` },
    license: main.license,
    author: main.author,
    contributors: main.contributors,
    homepage: `${REPO}#readme`,
    bugs: main.bugs,
    repository: main.repository,
    keywords: [...new Set(["mcp", "mcp-server", "model-context-protocol", "adobe", ...a.keywords, "claude", "cursor", "macos", "windows"])],
    files: ["index.mjs", "README.md", "LICENSE"],
    publishConfig: { access: "public" },
  };
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify(pkg, null, 2) + "\n");

  fs.writeFileSync(
    path.join(dir, "index.mjs"),
    `#!/usr/bin/env node
// ${a.app} only: starts ${main.name} with ADOBE_MCP_APPS=${a.apps}. Set ADOBE_MCP_APPS yourself to override.
process.env.ADOBE_MCP_APPS ||= ${JSON.stringify(a.apps)};
await import(${JSON.stringify(`${main.name}/server.mjs`)});
`
  );
  fs.copyFileSync(path.join(ROOT, "LICENSE"), path.join(dir, "LICENSE"));

  const cfg = (cmd, args) => JSON.stringify({ mcpServers: { [a.name.replace(/-mcp$/, "")]: { command: cmd, args } } }, null, 2);
  fs.writeFileSync(
    path.join(dir, "README.md"),
    `# ${a.app} MCP server

[![npm](https://img.shields.io/npm/v/${a.name}.svg)](https://www.npmjs.com/package/${a.name})
[![platform](https://img.shields.io/badge/platform-macOS%20%7C%20Windows-lightgrey.svg)](${REPO})
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](${REPO}/blob/main/LICENSE)

Let Claude, Cursor or any MCP client drive **Adobe ${a.app.replace(/^Adobe /, "")}**: ${a.pitch}.

This is the ${a.app}-only edition of [\`${main.name}\`](https://www.npmjs.com/package/${main.name}), which also
covers After Effects, Photoshop, Illustrator, Premiere Pro, Character Animator, Blender and Substance 3D Painter
with cross-app handoffs. Same code, same updates; this package just switches the other apps off.

## Try saying

${a.tryIt.map((t) => `- *"${t}"*`).join("\n")}

## Install

Claude Code:

\`\`\`bash
claude mcp add ${a.name.replace(/-mcp$/, "")} -- npx -y ${a.name}
\`\`\`

Claude Desktop, Cursor, Windsurf (macOS):

\`\`\`json
${cfg("npx", ["-y", a.name])}
\`\`\`

Windows: use \`"command": "cmd"\` with \`"args": ["/c", "npx", "-y", "${a.name}"]\`.

${a.setup ? `${a.setup}

\`\`\`bash
npx -y ${a.name} install
\`\`\`

` : ""}Check your setup any time:

\`\`\`bash
npx -y ${a.name} doctor
\`\`\`

Want every app? Use [\`${main.name}\`](https://www.npmjs.com/package/${main.name}). Full docs, tool list and
troubleshooting: ${REPO}#readme

MIT licence.
`
  );
  console.log(`built ${a.name}@${main.version} (ADOBE_MCP_APPS=${a.apps})`);
}
