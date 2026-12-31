import Ajv from "ajv";
import { parse } from "yaml";

const ajv = new Ajv({ allErrors: true, ownProperties: true });

export function readSplitContracts(markdown, ids) {
  const contracts = new Map();
  let anchor;
  let block;
  let lines = [];
  for (const line of markdown.split(/\r?\n/)) {
    if (block) {
      if (/^```\s*$/.test(line)) {
        if (block === "miku") {
          if (!anchor || contracts.has(anchor)) throw new Error("Missing or duplicate contract anchor");
          const contract = parse(lines.join("\n"));
          if (!contract || typeof contract !== "object" || Array.isArray(contract)) throw new Error("Invalid contract at " + anchor);
          for (const key of Object.keys(contract)) {
            if (!["bindings", "input_schema", "output_schema", "effect", "equals_inputs", "input_defaults", "enums"].includes(key)) throw new Error("Unknown contract key at " + anchor + ": " + key);
          }
          if (contract.effect !== undefined && contract.effect !== "external") throw new Error("Invalid effect at " + anchor);
          if (contract.input_defaults !== undefined &&
              (!contract.input_defaults || typeof contract.input_defaults !== "object" || Array.isArray(contract.input_defaults))) {
            throw new Error("Invalid input_defaults at " + anchor);
          }
          const bindings = contract.bindings ?? null;
          if (bindings !== null) {
            if (typeof bindings !== "object" || Array.isArray(bindings)) throw new Error("Invalid bindings at " + anchor);
            for (const reference of Object.values(bindings)) {
              if (typeof reference !== "string" || !/^[\w-]+(?:\.[\w-]+)*$/.test(reference) ||
                  !ids.has(reference.split(".")[0]) && !reference.startsWith("input.")) {
                throw new Error("Invalid binding at " + anchor + ": " + reference);
              }
            }
          }
          if (contract.equals_inputs !== undefined &&
              (contract.equals_inputs === null || typeof contract.equals_inputs !== "object" ||
               Array.isArray(contract.equals_inputs) ||
               Object.values(contract.equals_inputs).some(value => typeof value !== "string" || !value))) {
            throw new Error("Invalid equals_inputs at " + anchor);
          }
          contracts.set(anchor, { ...contract, bindings });
          for (const key of ["input_schema", "output_schema"]) {
            if (contract[key]) ajv.compile(contract[key]);
          }
          if (contract.enums !== undefined) {
            if (!contract.enums || typeof contract.enums !== "object" || Array.isArray(contract.enums) || !Object.keys(contract.enums).length) {
              throw new Error("Invalid enums at " + anchor);
            }
            for (const [field, options] of Object.entries(contract.enums)) {
              const schema = contract.output_schema?.properties?.[field];
              if (!options || typeof options !== "object" || Array.isArray(options) || !Object.keys(options).length ||
                  !schema || schema.type !== "string" || Object.values(options).some(display => typeof display !== "string" || !display.trim()) ||
                  new Set(Object.values(options)).size !== Object.keys(options).length ||
                  Object.values(options).some(display => Object.hasOwn(options, display)) ||
                  !Array.isArray(schema.enum) || schema.enum.length !== Object.keys(options).length ||
                  Object.keys(options).some(code => !schema.enum.includes(code))) {
                throw new Error("Invalid enum field " + field + " at " + anchor);
              }
            }
          }
        }
        block = undefined;
      } else if (block === "miku") lines.push(line);
      continue;
    }
    const fence = /^```(.*)$/.exec(line);
    if (fence) {
      block = fence[1].trim() || "other";
      lines = [];
      continue;
    }
    const heading = /^#+\s/.test(line);
    const declaration = /\[miku:bpmn:\w+:([\w-]+)\]\s*$/.exec(line);
    if (heading) anchor = declaration?.[1];
    if (/^<!-- miku:anchor /.test(line)) anchor = undefined;
  }
  if (block === "miku") throw new Error("Unclosed contract block");
  return Object.fromEntries(contracts);
}

export function verifySplitValue(schema, value, label) {
  if (!schema) return;
  const validate = ajv.compile(schema);
  if (!validate(value)) throw new Error(label + ": " + ajv.errorsText(validate.errors));
}

export function normalizeSplitEnums(contract, value, label) {
  if (!contract?.enums || !value || typeof value !== "object" || Array.isArray(value)) return value;
  const normalized = { ...value };
  for (const [field, options] of Object.entries(contract.enums)) {
    if (!Object.hasOwn(normalized, field)) continue;
    const given = normalized[field];
    if (typeof given !== "string") throw new Error(label + ": invalid output " + field);
    if (Object.hasOwn(options, given)) continue;
    const code = Object.entries(options).find(([, display]) => display === given)?.[0];
    if (code === undefined) throw new Error(label + ": invalid output " + field);
    normalized[field] = code;
  }
  return normalized;
}

export function resolveSplitInputs(contract, results, label) {
  const inputs = contract?.bindings ? Object.fromEntries(Object.entries(contract.bindings).map(([key, reference]) => {
    let value = results;
    for (const field of reference.split(".")) {
      if (value == null || !Object.hasOwn(value, field)) throw new Error(label + ": missing " + reference);
      value = value[field];
    }
    return [key, value];
  })) : results;
  verifySplitValue(contract?.input_schema, inputs, label + " inputs");
  return inputs;
}

export function verifySplitOutput(contract, output, inputs, label) {
  verifySplitValue(contract?.output_schema, output, label + " outputs");
  for (const [field, input] of Object.entries(contract?.equals_inputs ?? {})) {
    if (output == null || !Object.hasOwn(output, field) || !Object.hasOwn(inputs, input) ||
        !["string", "number", "boolean"].includes(typeof output[field]) || output[field] !== inputs[input]) {
      throw new Error(label + ": output " + field + " must match input " + input);
    }
  }
}
