#!/usr/bin/env bash
set -euo pipefail

archive="${1:?Supply the path to the skill ZIP}"
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
extracted="$temp/extracted"
unzip -q "$archive" -d "$extracted"
skill=skills/igapyon-miku-bpmn
cli="$skill/scripts/miku-bpmn.mjs"

# The bundle adds the generated CLI and the split example to the source skill.
mkdir "$temp/expected"
rsync -a --exclude=.DS_Store --exclude=.git --exclude=node_modules --exclude='*.py' \
  --exclude=__pycache__ --exclude=/.codex --exclude=/tmp --exclude=/output --exclude=/state \
  "$skill/" "$temp/expected/"
mkdir -p "$temp/expected/examples/split"
cp -R tests/processes/P90013 "$temp/expected/examples/split/"
test -s "$extracted/$cli"
cp "$extracted/$cli" "$temp/expected/scripts/miku-bpmn.mjs"
diff -qr "$temp/expected" "$extracted/$skill"
for file in LICENSE TODO.md package.json docs/miku-soft-reference.md; do
  cmp "$file" "$extracted/$file"
done

# Only the links and commands that depend on the source tree change in the ZIP.
sed 's|](docs/process-design.md)|](https://github.com/igapyon/miku-bpmn-skills/blob/devel/docs/process-design.md)|' README.md |
  cmp - "$extracted/README.md"
sed -e "s|node src/cli\.mjs|node $cli|g" -e "s|tests/processes|$skill/examples/split|g" docs/process-file-format.md |
  cmp - "$extracted/docs/process-file-format.md"

verifier="$PWD/scripts/verify-split-example.mjs"
cd "$extracted"
node --input-type=module <<'JS'
import fs from "node:fs";
import path from "node:path";

for (const file of ["README.md", "docs/process-file-format.md", "skills/igapyon-miku-bpmn/SKILL.md"]) {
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
