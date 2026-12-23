import Ajv from "ajv";
import { parseDocument, isMap, isScalar } from "yaml";

const inputValidator = new Ajv({ strict: true, strictRequired: false, ownProperties: true, allErrors: true });
const compiledInputSchemas = new WeakMap();
function compileInputSchema(schema) {
  let validate = compiledInputSchemas.get(schema);
  if (!validate) {
    validate = inputValidator.compile(schema);
    inputValidator.removeSchema(schema);
    compiledInputSchemas.set(schema, validate);
  }
  return validate;
}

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
    if (["input_schema", "display_by_input"].includes(pair.key.value)) {
      if (!isMap(pair.value)) fail(`${pair.key.value} must be a mapping`);
      continue;
    }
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
    if (!["inputs", "optional_inputs", "outputs", "enums", "summary", "call", "bindings", "returns", "routes", "same_as"].includes(pair.key.value)) fail(`unknown contract key ${pair.key.value}`);
    if (["call", "summary"].includes(pair.key.value)) {
      if (!isScalar(pair.value) || typeof pair.value.value !== "string") fail(`${pair.key.value} must be a string`);
    } else if (["bindings", "returns", "routes", "same_as"].includes(pair.key.value)) {
      if (!isMap(pair.value)) fail(`${pair.key.value} must be a mapping`);
      for (const entry of pair.value.items) {
        if (!isScalar(entry.key) || typeof entry.key.value !== "string" || !isScalar(entry.value)) fail("invalid mapping entry");
        if (pair.key.value !== "bindings" && typeof entry.value.value !== "string") fail("mapping target must be a string");
        if (pair.key.value === "same_as" && !/^(inputs|[A-Za-z][A-Za-z0-9_-]*)\.[A-Za-z_][A-Za-z0-9_]*$/.test(entry.value.value)) fail("invalid same_as reference");
      }
    } else if (pair.key.value === "enums") {
      if (!isMap(pair.value)) fail("enums must be a mapping");
      for (const field of pair.value.items) {
        if (!isScalar(field.key) || typeof field.key.value !== "string" || !isMap(field.value) || field.value.items.length < 2) fail("invalid enum field");
        const codes = new Set();
        const labels = new Set();
        for (const option of field.value.items) {
          if (!isScalar(option.key) || typeof option.key.value !== "string" || !/^[a-z][a-z0-9_-]*$/.test(option.key.value) || !isScalar(option.value) || typeof option.value.value !== "string" || !option.value.value.trim()) fail("invalid enum option");
          if (codes.has(option.key.value) || labels.has(option.value.value)) fail("duplicate enum option");
          codes.add(option.key.value);
          labels.add(option.value.value);
        }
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
  if (data.input_schema) {
    try { compileInputSchema(data.input_schema); }
    catch (error) { fail(`invalid input_schema: ${error.message}`); }
  }
  if (data.display_by_input) {
    const { field, present, absent } = data.display_by_input;
    if (Object.keys(data.display_by_input).length !== 3 ||
        ![field, present, absent].every(value => typeof value === "string" && value.trim())) {
      fail("display_by_input requires field, present and absent strings");
    }
  }
  for (const [field, options] of Object.entries(data.enums ?? {})) {
    if (!Object.hasOwn(data.outputs ?? {}, field) || data.outputs[field] !== "string") fail(`enum ${field} must be a string output`);
    if (Object.values(options).some(label => Object.hasOwn(options, label))) fail(`enum ${field} labels must differ from codes`);
  }
  if (data.summary !== undefined) {
    for (const [, name] of data.summary.matchAll(variablePattern)) {
      if (!Object.hasOwn(data.outputs ?? {}, name)) fail(`undeclared summary variable ${name}`);
    }
    if (/\{\{|\}\}/.test(data.summary.replace(variablePattern, ""))) fail("invalid summary template");
  }
  return data;
}

export function validateInputSchema(schema, inputs) {
  if (!schema) return;
  const validate = compileInputSchema(schema);
  if (!validate(inputs)) throw new Error(`invalid process inputs: ${inputValidator.errorsText(validate.errors)}`);
}

export function validateValues(types, values) {
  for (const [name, kind] of Object.entries(types ?? {})) {
    const value = Object.hasOwn(values, name) ? values[name] : undefined;
    if (kind === "integer" ? !Number.isSafeInteger(value) : typeof value !== "string") {
      throw new Error(`missing or invalid output ${name}`);
    }
  }
}

export function normalizeValues(contract, values) {
  const normalized = { ...values };
  for (const [field, options] of Object.entries(contract?.enums ?? {})) {
    if (!Object.hasOwn(normalized, field)) continue;
    const value = normalized[field];
    if (typeof value !== "string") throw new Error(`missing or invalid output ${field}`);
    if (Object.hasOwn(options, value)) continue;
    const code = Object.entries(options).find(([, label]) => label === value)?.[0];
    if (code === undefined) throw new Error(`missing or invalid output ${field}`);
    normalized[field] = code;
  }
  return normalized;
}

export function renderSummary(contract, values) {
  validateValues(contract.outputs, values);
  return (contract.summary ?? "").replace(variablePattern, (_, name) => String(values[name]));
}

export function bindingReference(value) {
  if (typeof value !== "string") return null;
  return /^\{\{([A-Za-z][A-Za-z0-9_-]*)\.([A-Za-z_][A-Za-z0-9_]*)\}\}$/.exec(value);
}
