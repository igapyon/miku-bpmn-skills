import AdmZip from "adm-zip";
import { open } from "node:fs/promises";
import { createHash } from "node:crypto";
import { basename } from "node:path";

const maxBytes = 128 * 1024 * 1024;

export async function inspectZip(path, expectedId) {
  const result = { path, archive_id: null, file_count: null, decision: "hold", reason: null };
  try {
    const handle = await open(path, "r");
    let data;
    try {
      const info = await handle.stat();
      if (!info.isFile() || info.size > maxBytes) throw new Error("unsupported archive size or type");
      const buffer = Buffer.alloc(info.size + 1);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      if (bytesRead !== info.size) throw new Error("archive changed while reading");
      data = buffer.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
    result.archive_id = createHash("sha256").update(data).digest("hex");
    if (expectedId && expectedId !== result.archive_id) throw new Error("archive changed");
    const archive = new AdmZip(data);
    const entries = archive.getEntries();
    let size = 0;
    for (const entry of entries) {
      size += entry.header.size;
      if (size > maxBytes) throw new Error("archive exceeds inspection limit");
    }
    if (!archive.test()) throw new Error("invalid archive member");
    result.file_count = entries.filter(entry => !entry.isDirectory).length;
    result.decision = result.file_count ? "allow" : "deny";
    result.reason = result.file_count ? `${basename(path)} を確認しました。格納ファイル数 ${result.file_count} 件。` : "empty archive";
  } catch (error) {
    result.reason = error.message;
  }
  return result;
}
