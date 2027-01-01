import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

// miku:anchor Read
export async function Read({ workDir }) {
  const data = JSON.parse(await readFile(join(workDir, "version.json"), "utf8"));
  return { current: data.version };
}

// miku:anchor Write
export async function Write({ workDir, inputs, executionId }) {
  const { current } = await Read({ workDir });
  if (inputs.decision !== "approve") throw new Error("Approval is required");
  const version = /^([0-9]+)\.([0-9]+)\.([0-9]+)$/;
  const proposed = version.exec(inputs.proposed)?.slice(1).map(BigInt);
  const before = version.exec(inputs.current)?.slice(1).map(BigInt);
  const diff = before && proposed?.findIndex((part, index) => part !== before[index]);
  if (diff == null || diff < 0 || proposed[diff] <= before[diff]) throw new Error("Expected a higher version");
  if (current === inputs.proposed) return { version: current };
  if (current !== inputs.current) throw new Error("The version changed before updating");
  const temporary = join(workDir, "version." + executionId + ".json");
  await writeFile(temporary, JSON.stringify({ version: inputs.proposed }) + "\n");
  await rename(temporary, join(workDir, "version.json"));
  return { version: inputs.proposed };
}

export const handlers = { Read, Write };

export const reconcilers = {
  async Write({ workDir, inputs }) {
    const { current } = await Read({ workDir });
    if (current === inputs.proposed) return { status: "applied", outputs: { version: current } };
    if (current === inputs.current) return { status: "not-applied" };
    return { status: "unknown" };
  }
};
