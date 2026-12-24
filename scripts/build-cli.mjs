import { build } from "esbuild";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = fileURLToPath(new URL("..", import.meta.url));
const manifest = JSON.parse(readFileSync(path.join(root, "package-lock.json"), "utf8"));
const notices = [];
for (const [location, info] of Object.entries(manifest.packages)) {
  if (!location || info.dev || info.optional) continue;
  const packageDirectory = path.join(root, location);
  const licenseFiles = readdirSync(packageDirectory)
    .filter(name => /^(?:licen[cs]e|copying|notice|unlicense)(?:[._ -].*)?$/i.test(name))
    .sort((left, right) => left.localeCompare(right));
  if (licenseFiles.length === 0) {
    throw new Error(`No license text found for ${location} @ ${info.version} (${info.license ?? "license metadata unavailable"})`);
  }
  const license = licenseFiles
    .map(name => `${name}\n${readFileSync(path.join(packageDirectory, name), "utf8")}`)
    .join("\n\n");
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
