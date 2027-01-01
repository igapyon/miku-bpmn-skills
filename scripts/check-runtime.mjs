import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../skills/igapyon-miku-bpmn/scripts/miku-bpmn.mjs', import.meta.url));
const { bpmnRuntime } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)));
if (createHash('sha256').update(readFileSync(cli)).digest('hex') !== bpmnRuntime.sha256 ||
    execFileSync(process.execPath, [cli, '--version'], { encoding: 'utf8' }).trim() !== bpmnRuntime.version) {
  throw Error('Bundled miku-bpmn does not match package.json');
}
