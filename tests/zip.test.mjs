import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import AdmZip from "adm-zip";
import { inspectZip } from "../src/zip.mjs";

test("archive identity, zero, count, corruption and replacement", async t => {
  const dir = mkdtempSync(join(tmpdir(),"miku-zip-"));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const path = join(dir,"sample.zip");
  assert.equal((await inspectZip(path)).decision,"hold");
  const zip = new AdmZip();
  zip.addFile("folder/", Buffer.alloc(0));
  zip.writeZip(path);
  const empty = await inspectZip(path);
  assert.equal(empty.decision,"deny");
  assert.equal(empty.file_count,0);
  zip.addFile("folder/a.txt",Buffer.from("a"));
  zip.writeZip(path);
  const good = await inspectZip(path);
  assert.equal(good.decision,"allow");
  assert.equal(good.file_count,1);
  assert.equal((await inspectZip(path,empty.archive_id)).file_count,null);
  writeFileSync(path,"broken");
  assert.equal((await inspectZip(path)).decision,"hold");
  assert.equal((await inspectZip(path,good.archive_id)).decision,"hold");
});
