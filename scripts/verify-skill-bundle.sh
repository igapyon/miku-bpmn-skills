#!/usr/bin/env bash
set -euo pipefail

version="$(node -p "JSON.parse(require('node:fs').readFileSync('package.json', 'utf8')).version")"
archive="${1:-bundle/igapyon-miku-bpmn-skills-$version.zip}"
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
extracted="$temp/extracted"
unzip -q "$archive" -d "$extracted"
skill=skills/igapyon-miku-bpmn
cli="$skill/scripts/miku-bpmn.mjs"

# Compare the packaged skill directly with its source files.
mkdir "$temp/expected"
rsync -a --exclude=.DS_Store --exclude=.git --exclude=node_modules --exclude='*.py' \
  --exclude=__pycache__ --exclude=/.codex --exclude=/tmp --exclude=/output --exclude=/state \
  "$skill/" "$temp/expected/"
test -s "$extracted/$cli"
diff -qr "$temp/expected" "$extracted/$skill"
for file in README.md LICENSE TODO.md package.json docs/miku-soft-reference.md; do
  cmp "$file" "$extracted/$file"
done

verifier="$PWD/scripts/verify-split-example.mjs"
cd "$extracted"
node --input-type=module <<'JS'
import fs from "node:fs";
import path from "node:path";

for (const file of ["README.md", "TODO.md", "skills/igapyon-miku-bpmn/SKILL.md", "skills/igapyon-miku-bpmn/references/process-file-format.md"]) {
  const body = fs.readFileSync(file, "utf8");
  for (const [, link] of body.matchAll(/\]\(([^)]+)\)/g)) {
    if (/^(?:https?:|#)/.test(link)) continue;
    const target = path.resolve(path.dirname(file), link.split("#")[0]);
    if (!target.startsWith(process.cwd() + path.sep) || !fs.existsSync(target)) {
      throw new Error(`${file}: missing bundled link target ${link}`);
    }
  }
}
JS
node "$cli" split-check "$skill/examples/bpmn" > /dev/null
node "$cli" split-check "$skill/examples/split" > /dev/null
node "$cli" mermaid "$skill/examples/split/P90013/P90013-00000.bpmn" --check
node "$verifier" "$cli" "$temp"
