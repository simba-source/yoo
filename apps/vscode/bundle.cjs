"use strict";

/**
 * Bundles the runtime and MCP server into single files inside the extension so the
 * packaged VSIX is fully self-contained: no pnpm install, no node_modules, no repo.
 * Output paths match what runtime.js and mcp-register.js look for inside the VSIX.
 * Generated at package time (vscode:prepublish); never committed.
 */
const esbuild = require("esbuild");
const { join } = require("node:path");

const root = join(__dirname, "..", "..");

const shared = {
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  logLevel: "warning",
  // ESM output wrapping CJS deps (ws) needs a real require for their internals.
  banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
  // ws ships an optional native acceleration dep; pure-JS fallback is fine.
  external: ["bufferutil", "utf-8-validate"],
};

async function main() {
  await esbuild.build({
    ...shared,
    entryPoints: [join(root, "apps", "runtime", "dist", "index.js")],
    // .mjs because the extension package is CommonJS; these bundles are ESM.
    outfile: join(__dirname, "runtime", "dist", "index.mjs"),
  });
  await esbuild.build({
    ...shared,
    entryPoints: [join(root, "apps", "mcp", "dist", "index.js")],
    outfile: join(__dirname, "mcp", "dist", "index.mjs"),
  });
  console.log("Yoo: bundled runtime + MCP server into the extension");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
