import { build, context } from "esbuild";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const production = process.argv.includes("--production");
const watch = process.argv.includes("--watch");
const root = path.dirname(new URL(import.meta.url).pathname);

const common = {
  bundle: true,
  sourcemap: !production,
  minify: production,
  logLevel: "info",
  define: {
    "process.env.NODE_ENV": JSON.stringify(production ? "production" : "development"),
  },
};

const extensionOptions = {
  ...common,
  entryPoints: [path.join(root, "src/extension.ts")],
  outfile: path.join(root, "dist/extension.js"),
  platform: "node",
  format: "cjs",
  target: "node20",
  external: ["vscode", "@vscode/os-proxy-resolver"],
};

const videoPanelOptions = {
  ...common,
  entryPoints: [path.join(root, "webview/src/videoPanel.ts")],
  outfile: path.join(root, "dist/videoPanel.js"),
  platform: "browser",
  format: "iife",
  target: "chrome114",
};

const webviewOptions = {
  ...common,
  entryPoints: [path.join(root, "webview/src/main.tsx")],
  outfile: path.join(root, "dist/webview.js"),
  platform: "browser",
  format: "iife",
  target: "chrome114",
};

async function run() {
  await rm(path.join(root, "dist"), { recursive: true, force: true });
  await mkdir(path.join(root, "dist"), { recursive: true });

  if (watch) {
    const extensionContext = await context(extensionOptions);
    const webviewContext = await context(webviewOptions);
    const videoPanelContext = await context(videoPanelOptions);
    await Promise.all([
      extensionContext.watch(),
      webviewContext.watch(),
      videoPanelContext.watch(),
    ]);
    console.log("[watch] extension and webview are being watched");
    return;
  }

  await Promise.all([build(extensionOptions), build(webviewOptions), build(videoPanelOptions)]);
  console.log(`[build] done (${production ? "production" : "development"})`);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
