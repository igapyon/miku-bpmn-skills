import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const manifest = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const version = manifest.version;
if (typeof version !== "string" || !/^\d+\.\d+\.\d+$/.test(version)) {
  throw new Error(`package.json version must be stable SemVer (x.y.z); received ${String(version)}`);
}

const skill = "skills/igapyon-miku-bpmn";
const skillRoot = path.join(root, skill);
const output = path.join(root, "bundle");
const zipName = `igapyon-miku-bpmn-skills-${version}.zip`;
const bundleFiles = ["README.md", "LICENSE", "TODO.md", "package.json", "docs/miku-soft-reference.md", "docs/process-file-format.md"];
const excluded = new Set([".DS_Store", ".git", "node_modules"]);
const skillScratch = new Set([".codex", "tmp", "output", "state"]);

for (const required of [...bundleFiles, `${skill}/SKILL.md`]) {
  const fullPath = path.join(root, required);
  if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
    throw new Error(`Required bundle input is missing: ${required}`);
  }
}

fs.mkdirSync(output, { recursive: true });
const dateParts = new Intl.DateTimeFormat("en", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).formatToParts(new Date());
const workDate = `${dateParts.find(({ type }) => type === "year").value}${dateParts.find(({ type }) => type === "month").value}${dateParts.find(({ type }) => type === "day").value}`;
const temporaryRoot = path.join(root, "workplace", workDate, "miku-bpmn", "bundle-build");
fs.mkdirSync(temporaryRoot, { recursive: true });
const temporary = fs.mkdtempSync(path.join(temporaryRoot, ".build-"));
try {
  const contents = path.join(temporary, "contents");
  fs.mkdirSync(path.join(contents, "skills"), { recursive: true });
  for (const file of bundleFiles) {
    const destination = path.join(contents, file);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    const source = path.join(root, file);
    if (file === "README.md") {
      const readme = fs.readFileSync(source, "utf8")
        .replace("](docs/process-design.md)", "](https://github.com/igapyon/miku-bpmn-skills/blob/devel/docs/process-design.md)");
      fs.writeFileSync(destination, readme);
    } else if (file === "docs/process-file-format.md") {
      const guide = fs.readFileSync(source, "utf8")
        .replaceAll("node src/cli.mjs", `node ${skill}/scripts/miku-bpmn.mjs`)
        .replaceAll("tests/processes", `${skill}/examples/split`);
      fs.writeFileSync(destination, guide);
    } else {
      fs.copyFileSync(source, destination);
    }
  }

  fs.cpSync(skillRoot, path.join(contents, skill), {
    recursive: true,
    filter: (source) => {
      const name = path.basename(source);
      if (excluded.has(name) || name.endsWith(".py") || name === "__pycache__") return false;
      const relative = path.relative(skillRoot, source).split(path.sep).join("/");
      return ![...skillScratch].some((entry) => relative === entry || relative.startsWith(`${entry}/`));
    },
  });

  fs.cpSync(
    path.join(root, "tests/processes/P90013"),
    path.join(contents, skill, "examples", "split", "P90013"),
    { recursive: true }
  );

  const bundledCli = path.join(contents, skill, "scripts/miku-bpmn.mjs");
  execFileSync(process.execPath, [path.join(root, "scripts/build-cli.mjs"), bundledCli], { stdio: "inherit" });
  for (const directory of ["bpmn", "split"]) {
    const result = execFileSync(process.execPath, [
      bundledCli, "split-check", path.join(contents, skill, "examples", directory)
    ], { encoding: "utf8" });
    console.log("Checked " + JSON.parse(result).definitions + " definitions in examples/" + directory);
  }

  const zipPath = path.join(temporary, zipName);
  execFileSync("zip", ["-X", "-qr", zipPath, ...bundleFiles, "skills"], {
    cwd: contents,
    stdio: "inherit",
  });
  if (!fs.existsSync(zipPath) || fs.statSync(zipPath).size === 0) {
    throw new Error("ZIP command did not produce a non-empty archive");
  }
  fs.renameSync(zipPath, path.join(output, zipName));
  console.log(`Generated bundle/${zipName}`);
} finally {
  fs.rmSync(temporary, { recursive: true, force: true });
}
