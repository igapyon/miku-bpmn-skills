import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = fileURLToPath(new URL("..", import.meta.url));
const manifest = JSON.parse(readFileSync(path.join(root, "package-lock.json"), "utf8"));
const notices = [];
for (const [location, info] of Object.entries(manifest.packages)) {
  if (!location || info.dev || info.optional) continue;
  const license = readFileSync(path.join(root, location, "LICENSE"), "utf8");
  notices.push(`${location} @ ${info.version}\n${license}`);
}
const output = process.argv[2] ?? path.join(root, "workplace/miku-bpmn/miku-bpmn.mjs");
await build({
  entryPoints: [path.join(root, "src/cli.mjs")],
  outfile: output,
  bundle: true,
  platform: "node",
  format: "esm",
  banner: { js: `/*\n${notices.join("\n\n").replaceAll("*/", "* /")}\n*/\nimport { createRequire } from "node:module"; const require = createRequire(import.meta.url);` }
});
