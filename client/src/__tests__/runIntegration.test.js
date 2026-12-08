import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(__dirname, "../..");
const require = createRequire(import.meta.url);
const esbuild = require(path.join(clientRoot, "node_modules/esbuild"));

const entryFile = path.resolve(__dirname, "integration.test.jsx");
const outDir = path.join(clientRoot, "node_modules/.cache");
const fallbackTempFile = path.join(os.tmpdir(), "verix-integration.bundle.mjs");

test("Bundled React integration suite passes all mocked API & rendering scenarios", async () => {
  const cssStubPlugin = {
    name: "ignore-css",
    setup(build) {
      build.onLoad({ filter: /\.css$/ }, () => ({
        contents: "",
        loader: "js",
      }));
    },
  };

  const bundleResult = await esbuild.build({
    entryPoints: [entryFile],
    write: false,
    bundle: true,
    platform: "node",
    format: "esm",
    jsx: "automatic",
    packages: "external",
    define: { "import.meta.env": "{}" },
    plugins: [cssStubPlugin],
  });

  const code = bundleResult.outputFiles[0].text;
  // Rewrite external bare imports to absolute file:// paths under client/node_modules
  // so the bundle executes cleanly from os.tmpdir().
  const nodeModulesDir = path.join(clientRoot, "node_modules");
  const pkgMap = {
    react: path.join(nodeModulesDir, "react/index.js"),
    "react/jsx-runtime": path.join(nodeModulesDir, "react/jsx-runtime.js"),
    "react-dom/server": path.join(nodeModulesDir, "react-dom/server.node.js"),
    "react-router-dom": path.join(nodeModulesDir, "react-router-dom/dist/index.mjs"),
    axios: path.join(nodeModulesDir, "axios/index.js"),
  };

  let rewritten = code;
  for (const [pkg, target] of Object.entries(pkgMap)) {
    const fileUrl = new URL(`file:///${target.replace(/\\/g, "/")}`).href;
    rewritten = rewritten.replaceAll(`"${pkg}"`, `"${fileUrl}"`);
  }

  fs.writeFileSync(fallbackTempFile, rewritten, "utf8");

  try {
    const result = spawnSync(process.execPath, ["--test", fallbackTempFile], {
      encoding: "utf8",
    });

    if (result.stdout) process.stdout.write(result.stdout);
    if (result.status !== 0) {
      assert.fail(`Integration bundle failed:\n${result.stdout}\n${result.stderr}`);
    }
  } finally {
    try {
      fs.unlinkSync(fallbackTempFile);
    } catch {
      // Ignore temp cleanup failures
    }
  }
});
