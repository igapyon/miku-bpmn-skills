import { test } from "node:test";
import assert from "node:assert/strict";
import { readContract, normalizeValues, renderSummary } from "../src/contract.mjs";

const source = 'outputs:\n  file_count: integer\nsummary: "{{file_count}} 件を確認しました。"';
test("P90010 output and summary", () => {
  const contract = readContract(source);
  assert.equal(renderSummary(contract, {file_count: 0}), "0 件を確認しました。");
  assert.throws(() => renderSummary(contract, {file_count: "2"}), /invalid output/);
  assert.throws(() => renderSummary(contract, {file_count: null}), /invalid output/);
  assert.throws(() => readContract(source.replace("{{file_count}}", "{{file_total}}")), /undeclared/);
  assert.throws(() => readContract(source.replace("file_count: integer", "file_count: integer\n  file_count: integer")), /unique/i);
  assert.throws(() => readContract("outputs:\n  count: unknown"), /invalid name or type/);
  assert.throws(() => readContract("outputs: &a { count: integer }\ninputs: *a"), /mapping/);
});

test("enum labels normalize to canonical output codes", () => {
  const contract = readContract(`outputs: {color: string}\nenums: {color: {red: 赤, blue: 青, green: 緑}}`);
  assert.deepEqual(normalizeValues(contract, {color:"赤"}), {color:"red"});
  assert.deepEqual(normalizeValues(contract, {color:"blue"}), {color:"blue"});
  assert.deepEqual(normalizeValues(contract, {color:"緑"}), {color:"green"});
  assert.throws(() => normalizeValues(contract, {color:"azure"}), /invalid output color/);
  assert.throws(() => readContract(`outputs: {color: string}\nenums: {color: {red: 赤}}`), /invalid enum field/);
});
