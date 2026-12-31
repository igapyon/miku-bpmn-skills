import { writeFile } from "node:fs/promises";

export async function acquireStateLock(lock, contents) {
  try {
    await writeFile(lock, contents, { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (error.code === "EEXIST") {
      error.message += "; state is locked; stop and verify all processes using this state before any recovery; do not remove the lock while a process may be running";
    }
    throw error;
  }
}
