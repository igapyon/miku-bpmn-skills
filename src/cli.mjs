// Compatibility entry for clients using the previous source path.
import { fileURLToPath } from "node:url";

const [, , command, action, target] = process.argv;
if (command === "split-run" && action === "start" && /^P90013(?:-\d{5})?$/.test(target)
    && !process.argv.some(arg => arg === "--definition-root" || arg.startsWith("--definition-root="))) {
  process.argv.push("--definition-root", fileURLToPath(new URL("../skills/igapyon-miku-bpmn/examples/split/", import.meta.url)));
}
await import("../skills/igapyon-miku-bpmn/scripts/miku-bpmn.mjs");
