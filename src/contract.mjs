import { parseDocument, isMap, isScalar } from "yaml";

const allowedTypes = new Set(["path", "string", "integer"]);
const variablePattern = /\{\{([^{}]+)\}\}/g;

export function readContract(source, line = 1) {
  const fail = (message) => { throw new Error(`line ${line}: ${message}`); };
  const document = parseDocument(source, { uniqueKeys: true });
  if (document.errors.length > 0 || document.warnings.length > 0) {
    fail([...document.errors, ...document.warnings].map(error => error.message).join("\n"));
  }
  if (!isMap(document.contents)) fail("expected contract mapping");
  for (const pair of document.contents.items) {
    if (!isScalar(pair.key) || typeof pair.key.value !== "string") fail("expected string key");
    if (pair.key.value === "effect") {
      if (!isScalar(pair.value) || pair.value.value !== "external") fail("invalid effect");
      continue;
    }
    if (pair.key.value === "verify") {
      if (!isScalar(pair.value) || !["zip-inspect", "zip-attach"].includes(pair.value.value)) fail("invalid verification");
      continue;
    }
    if (pair.key.value === "endpoint") {
      if (!isScalar(pair.value) || typeof pair.value.value !== "string" || !pair.value.value.trim()) fail("invalid endpoint");
      continue;
    }
    if (pair.key.value === "subject") {
      if (!isScalar(pair.value) || typeof pair.value.value !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(pair.value.value)) fail("invalid approval subject");
      continue;
    }
    if (pair.key.value === "approval") {
      if (!isScalar(pair.value) || pair.value.value !== "required") fail("invalid approval");
      continue;
    }
    if (!["inputs", "optional_inputs", "outputs", "summary", "call", "bindings", "returns", "routes"].includes(pair.key.value)) fail(`unknown contract key ${pair.key.value}`);
    if (["call", "summary"].includes(pair.key.value)) {
      if (!isScalar(pair.value) || typeof pair.value.value !== "string") fail(`${pair.key.value} must be a string`);
    } else if (["bindings", "returns", "routes"].includes(pair.key.value)) {
      if (!isMap(pair.value)) fail(`${pair.key.value} must be a mapping`);
      for (const entry of pair.value.items) {
        if (!isScalar(entry.key) || typeof entry.key.value !== "string" || !isScalar(entry.value)) fail("invalid mapping entry");
        if (pair.key.value !== "bindings" && typeof entry.value.value !== "string") fail("mapping target must be a string");
      }
    } else {
      if (!isMap(pair.value)) fail(`${pair.key.value} must be a mapping`);
      for (const entry of pair.value.items) {
        if (!isScalar(entry.key) || typeof entry.key.value !== "string" ||
            !/^[A-Za-z_][A-Za-z0-9_]*$/.test(entry.key.value) ||
            !isScalar(entry.value) || !allowedTypes.has(entry.value.value)) {
          fail("invalid name or type");
        }
      }
    }
  }
  const data = document.toJS({ maxAliasCount: 0 });
  if (data.summary !== undefined) {
    for (const [, name] of data.summary.matchAll(variablePattern)) {
      if (!Object.hasOwn(data.outputs ?? {}, name)) fail(`undeclared summary variable ${name}`);
    }
    if (/\{\{|\}\}/.test(data.summary.replace(variablePattern, ""))) fail("invalid summary template");
  }
  return data;
}

export function validateValues(types, values) {
  for (const [name, kind] of Object.entries(types ?? {})) {
    const value = Object.hasOwn(values, name) ? values[name] : undefined;
    if (kind === "integer" ? !Number.isSafeInteger(value) : typeof value !== "string") {
      throw new Error(`missing or invalid output ${name}`);
    }
  }
}

export function renderSummary(contract, values) {
  validateValues(contract.outputs, values);
  return (contract.summary ?? "").replace(variablePattern, (_, name) => String(values[name]));
}

export function bindingReference(value) {
  if (typeof value !== "string") return null;
  return /^\{\{([A-Za-z][A-Za-z0-9_-]*)\.([A-Za-z_][A-Za-z0-9_]*)\}\}$/.exec(value);
}
