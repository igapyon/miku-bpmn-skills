import { readContract, validateValues, bindingReference } from "./contract.mjs";

const declaration = /^(#+) (.+) \[(process|task|user|subprocess|call|decision|gateway) ([A-Za-z][A-Za-z0-9_-]*)\]$/;
export const bpmnTypes = Object.freeze({
  process: "Process", task: "Task", decision: "Task", user: "UserTask",
  subprocess: "SubProcess", call: "CallActivity", gateway: "ExclusiveGateway"
});
const bpmnKinds = new Map(Object.entries(bpmnTypes)
  .filter(([kind]) => kind !== "decision")
  .map(([kind, type]) => [type[0].toLowerCase() + type.slice(1), kind]));
const bpmnHeading = /^(#+) (.+) \[miku:bpmn:([A-Za-z]+):([A-Za-z][A-Za-z0-9_-]*)\]$/;
const marker = "<!-- miku-bpmn: markdown-v1 -->";
const roleAnchor = /^\[miku:(ai:compute|human:input|human:action|human:approval)\]$/;

function step(kind, ident, name, line) {
  return { kind, ident, name, line, children: [], routes: [], called: null, contract: null, body: [] };
}

function fail(line, message) {
  throw new Error(`line ${line}: ${message}`);
}

export function parseMarkdown(source) {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  if (lines.at(-1) === "") lines.pop();
  if (![marker, "<!-- miku-bpmn: markdown-v2 -->"].includes(lines[0])) fail(1, "explicit markdown-v1 marker required");
  const version2 = lines[0].includes("markdown-v2");
  const root = step("process", "", "", 1);
  let stack = [root];
  const ids = new Set();
  let fence = null;
  for (let index = 1; index < lines.length; index++) {
    const line = lines[index];
    const number = index + 1;
    const current = stack.at(-1);
    const match = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (match && match[1][0] === fence.marker[0] && match[1].length >= fence.marker.length && !match[2].trim()) {
        if (fence.contract) {
          current.contract = readContract(fence.lines.join("\n"), fence.line);
          const contract = current.contract;
          if (contract.input_schema && (!version2 || current.kind !== "process")) fail(number, "input_schema requires a markdown-v2 process");
          if (contract.display_by_input && (!version2 || current.kind !== "user" || contract.approval)) fail(number, "display_by_input requires an ordinary markdown-v2 user step");
          if (contract.approval && (!version2 || current.kind !== "user")) fail(number, "approval requires a user step");
          if (contract.call !== undefined) {
            if (!version2 || current.kind !== "call" || !/^P\d{5}-\d{5}$/.test(contract.call)) fail(number, "invalid call declaration");
            current.called = contract.call;
          }
          if (contract.routes !== undefined) {
            if (!version2 || current.kind !== "gateway") fail(number, "invalid routes declaration");
            current.routes = Object.entries(contract.routes);
          }
          if ((contract.bindings || contract.returns) && (!version2 || current.kind !== "call" || !contract.call)) fail(number, "mappings require call declaration");
        }
        else if (fence.display) current.presentation.display = fence.lines.join("\n");
        else current.body.push(line);
        fence = null;
      } else if (fence.contract || fence.display) {
        fence.lines.push(line);
      } else {
        current.body.push(line);
      }
      continue;
    }
    if (current.presentation?.displayPending && line.trim()) {
      if (!match || match[2].trim() !== "text") fail(number, "display requires a text fence");
      delete current.presentation.displayPending;
      fence = { marker: match[1], display: true, lines: [] };
      continue;
    }
    if (match) {
      const contract = match[2].trim() === "miku";
      if (contract && (!root.ident || current.contract !== null)) fail(number, "orphan or duplicate miku block");
      fence = { marker: match[1], contract, lines: [], line: number + 1 };
      if (!contract) current.body.push(line);
      continue;
    }
    const anchor = version2 ? bpmnHeading.exec(line) : null;
    const heading = anchor
      ? [line, anchor[1], anchor[2], bpmnKinds.get(anchor[3]), anchor[4]]
      : declaration.exec(line);
    if (anchor && !heading[3]) fail(number, `unsupported BPMN element ${anchor[3]}`);
    if (heading) {
      const [, hashes, name, kind, ident] = heading;
      const depth = hashes.length;
      if (ids.has(ident) || ident.startsWith("Generated_")) fail(number, `invalid or duplicate ID ${ident}`);
      ids.add(ident);
      if (depth === 1) {
        if (kind !== "process" || root.ident) fail(number, "expected one process");
        Object.assign(root, { ident, name });
        if (anchor) root.bpmnAnchor = `[miku:bpmn:${anchor[3]}:${ident}]`;
      } else {
        if (!root.ident || kind === "process" || depth > stack.length + 1) fail(number, "invalid heading depth or kind");
        stack = stack.slice(0, depth - 1);
        const parent = stack.at(-1);
        if (!["process", "subprocess"].includes(parent.kind)) fail(number, "parent must be subprocess");
        const child = step(kind, ident, name, number);
        if (anchor) child.bpmnAnchor = `[miku:bpmn:${anchor[3]}:${ident}]`;
        parent.children.push(child);
        stack.push(child);
      }
    } else if (version2 && roleAnchor.test(line)) {
      const [actor, action] = roleAnchor.exec(line)[1].split(":");
      if (current.kind !== (actor === "ai" ? "task" : "user") || current.presentation?.actor) fail(number, "conflicting or duplicate role anchor");
      current.presentation = { ...current.presentation, actor, action };
    } else if (version2 && ["[miku:display]", "[miku:bpmn:display]"].includes(line)) {
      if (current.kind !== "user" || current.presentation?.display !== undefined) fail(number, "display requires a user step and may appear once");
      current.presentation = { ...current.presentation, displayPending: true };
    } else if (line.startsWith("[miku:bpmn:") || /^#+.*\[miku:bpmn:/.test(line)) {
      fail(number, "invalid BPMN anchor");
    } else if (/^#+.*\[[a-z]+ /.test(line)) {
      fail(number, "unsupported step heading");
    } else if (line.startsWith("呼出: ")) {
      if (version2 || current.kind !== "call" || current.called !== null) fail(number, "unexpected call target");
      const target = line.slice(4).trim();
      if (!/^P\d{5}-\d{5}$/.test(target)) fail(number, "invalid call target");
      current.called = target;
    } else if (line.startsWith("遷移: ")) {
      const route = /^遷移: (.+?) -> (.+)$/.exec(line);
      if (version2 || current.kind !== "gateway" || !route || !route[1].trim() || !route[2].trim()) fail(number, "invalid route");
      current.routes.push([route[1].trim(), route[2].trim()]);
    } else {
      current.body.push(line);
    }
  }
  if (fence || !root.ident || !root.children.length) fail(lines.length, "missing process steps or unclosed code fence");
  function validatePresentation(node) {
    const presentation = node.presentation;
    if (presentation) {
      if (presentation.displayPending) fail(node.line, "missing display fence");
      if (presentation.actor && ((presentation.action === "approval") !== (node.contract?.approval === "required"))) fail(node.line, "role anchor conflicts with approval contract");
      const subject = node.contract?.subject;
      for (const match of (presentation.display ?? "").matchAll(/\{\{(.*?)\}\}/g)) {
        if (!subject || match[1] !== subject) fail(node.line, "unknown display variable " + match[1]);
      }
      if (subject && presentation.display !== undefined && !presentation.display.includes("{{" + subject + "}}")) fail(node.line, "display must include approval subject");
    }
    node.children.forEach(validatePresentation);
  }
  validatePresentation(root);
  return root;
}

export function validateModel(root, availableCalls = [], definitions = new Map()) {
  const targets = new Set([...availableCalls, ...definitions.keys()]);
  function checkEquality(node, owner, sources) {
    for (const [output, reference] of Object.entries(node.contract?.same_as ?? {})) {
      if (!Object.hasOwn(node.contract.outputs ?? {}, output)) fail(node.line, `same_as output ${output} is undeclared`);
      const [source, field] = reference.split(".");
      const types = source === "inputs" ? owner.contract?.inputs : sources.find(step => step.ident === source)?.contract?.outputs;
      if (!types || !Object.hasOwn(types, field) || types[field] !== node.contract.outputs[output]) fail(node.line, `invalid same_as reference ${reference}`);
    }
  }
  checkEquality(root, root, root.children);
  function scope(owner) {
    if (!owner.children.length) fail(owner.line, "empty scope");
    const ids = new Set(owner.children.map(child => child.ident));
    for (const [index, child] of owner.children.entries()) {
      const display = child.contract?.display_by_input;
      if (display) {
        if (child.presentation?.display !== undefined || !Object.hasOwn({ ...owner.contract?.inputs, ...owner.contract?.optional_inputs }, display.field)) {
          fail(child.line, "display_by_input must name a declared process input and supply the only display");
        }
        for (const template of [display.present, display.absent]) {
          const variables = /\{\{([^{}]+)\}\}/g;
          for (const [, field] of template.matchAll(variables)) {
            if (!Object.hasOwn(owner.children[index - 1]?.contract?.outputs ?? {}, field)) fail(child.line, `unknown preceding output ${field}`);
          }
          if (/\{\{|\}\}/.test(template.replace(variables, ""))) fail(child.line, "invalid display template");
        }
      }
      const subject = child.contract?.subject;
      if (subject !== undefined) {
        const previous = owner.children[index - 1];
        if (child.kind !== "user" || child.contract.approval !== "required" || previous?.kind !== "task" || !Object.hasOwn(previous.contract?.outputs ?? {}, subject)) fail(child.line, "approval subject must reference the preceding task output");
      }
      if (child.contract?.same_as && child.kind !== "task") fail(child.line, "same_as requires a task or process");
      checkEquality(child, owner, owner.children.slice(0, index));
      if (child.kind === "subprocess") scope(child);
      if (child.kind === "call" && !targets.has(child.called)) fail(child.line, `missing call target ${child.called}`);
      if (child.kind === "call" && child.contract?.call) {
        const callee = definitions.get(child.called);
        if (!callee) fail(child.line, "typed call requires target definition");
        const inputs = { ...callee.contract?.inputs, ...Object.fromEntries(Object.entries(callee.contract?.optional_inputs ?? {}).filter(([key]) => Object.hasOwn(child.contract.bindings ?? {}, key))) };
        const outputs = callee.contract?.outputs ?? {};
        const bindings = child.contract.bindings ?? {};
        const returns = child.contract.returns ?? {};
        const literals = {};
        const literalTypes = {};
        for (const [key, type] of Object.entries(inputs)) {
          const reference = bindingReference(bindings[key]);
          if (!reference) {
            literals[key] = bindings[key];
            literalTypes[key] = type;
          } else {
            const [, source, field] = reference;
            const types = source === "inputs" ? owner.contract?.inputs : owner.children.slice(0,index).find(step => step.ident === source)?.contract?.outputs;
            if (!types || !Object.hasOwn(types, field) || types[field] !== type) fail(child.line, `invalid binding reference ${bindings[key]}`);
          }
        }
        validateValues(literalTypes, literals);
        for (const key of Object.keys(bindings)) {
          if (!Object.hasOwn(inputs, key)) fail(child.line, `unknown input ${key}`);
        }
        for (const [local, remote] of Object.entries(returns)) {
          if (!Object.hasOwn(outputs, remote) || child.contract.outputs?.[local] !== outputs[remote]) fail(child.line, `invalid child output mapping ${local}`);
        }
        for (const local of Object.keys(child.contract.outputs ?? {})) {
          if (!Object.hasOwn(returns, local)) fail(child.line, `missing output mapping ${local}`);
        }
      }
      if (child.kind === "gateway") {
        const conditions = child.routes.map(([condition]) => condition);
        if (conditions.length < 2 || new Set(conditions).size !== conditions.length || !conditions.includes("default")) {
          fail(child.line, "gateway needs distinct routes and one default");
        }
        for (const [, target] of child.routes) {
          if (target !== "end" && !ids.has(target)) fail(child.line, `unknown route target ${target}`);
        }
      }
    }
  }
  scope(root);
  return root;
}
