import { BpmnModdle } from "bpmn-moddle";
import { bpmnTypes, validateModel } from "./markdown.mjs";

const moddle = new BpmnModdle();
const create = (type, attributes) => moddle.create(`bpmn:${type}`, attributes);

export async function readBpmn(xml, availableCalls = []) {
  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml)) throw new Error("DTD and entity declarations are unsupported");
  const { rootElement, warnings } = await moddle.fromXML(xml);
  if (warnings.length) throw new Error(warnings.map(w => w.message).join("\n"));
  const processes = rootElement.rootElements.filter(node => node.$type === "bpmn:Process");
  if (!processes.length) throw new Error("missing BPMN process");
  const targets = new Set([...availableCalls, ...processes.map(p => p.id)]);
  for (const item of rootElement.imports ?? []) {
    const match = /(?:^|\/)([A-Za-z_][\w-]*)\.bpmn$/.exec(item.location ?? "");
    if (match) targets.add(match[1]);
  }
  function scope(owner) {
    const elements = owner.flowElements ?? [];
    const nodes = new Set(elements.filter(node => node.$type !== "bpmn:SequenceFlow"));
    for (const node of elements) {
      if (node.$type === "bpmn:SequenceFlow") {
        for (const endpoint of ["sourceRef", "targetRef"]) {
          if (!nodes.has(node[endpoint])) throw new Error(`${node.id}: invalid ${endpoint}`);
        }
      }
      if (node.$type === "bpmn:CallActivity") {
        const target = node.calledElement?.split(":").at(-1);
        if (!targets.has(target)) throw new Error(`${node.id}: missing call target ${target}`);
      }
      if (node.$type === "bpmn:SubProcess") scope(node);
    }
  }
  for (const process of processes) scope(process);
  return rootElement;
}

export async function checkBpmnAnchors(model, xml, availableCalls = []) {
  const { rootElements } = await readBpmn(xml, availableCalls);
  function check(node, siblings) {
    const match = siblings.find(element => element.id === node.ident);
    if (!match) throw new Error(`line ${node.line}: BPMN element ${node.ident} is missing from its scope`);
    const expectedType = `bpmn:${bpmnTypes[node.kind]}`;
    if (match.$type !== expectedType) {
      throw new Error(`line ${node.line}: BPMN element ${node.ident} is ${match.$type}, expected ${expectedType}`);
    }
    for (const child of node.children) check(child, match.flowElements ?? []);
  }
  check(model, rootElements);
}

export async function compileBpmn(model, availableCalls = [], definitions = new Map()) {
  validateModel(model, availableCalls, definitions);
  availableCalls = [...availableCalls, ...definitions.keys()];
  const process = create("Process", { id: model.ident, name: model.name, isExecutable: false });
  if (model.bpmnAnchor) process.documentation = [create("Documentation", { text: model.bpmnAnchor })];
  const root = create("Definitions", { id: "Generated_definitions", targetNamespace: `https://example.org/miku-bpmn/${model.ident}`, rootElements: [process] });
  function scope(container, owner) {
    const start = create("StartEvent", { id: `Generated_${owner.ident}_start` });
    const end = create("EndEvent", { id: `Generated_${owner.ident}_end` });
    const nodes = new Map();
    for (const step of owner.children) {
      const node = create(bpmnTypes[step.kind], { id: step.ident, name: step.name });
      if (step.presentation || step.bpmnAnchor) {
        const presentation = step.presentation ?? {};
        const details = [
          step.bpmnAnchor,
          presentation.actor && `actor=${presentation.actor}`,
          presentation.action && `action=${presentation.action}`,
          presentation.display !== undefined && `display=${presentation.display}`
        ].filter(Boolean).join("\n");
        node.documentation = [create("Documentation", { text: details })];
      }
      if (step.kind === "call") node.calledElement = step.called;
      if (step.kind === "subprocess") scope(node, step);
      nodes.set(step.ident, node);
    }
    const elements = [start, ...nodes.values(), end];
    let counter = 0;
    function flow(source, target, condition) {
      const edge = create("SequenceFlow", { id: `Generated_${owner.ident}_flow_${++counter}`, sourceRef: source, targetRef: target });
      if (condition === "default") source.default = edge;
      else if (condition) edge.name = condition;
      elements.push(edge);
    }
    flow(start, nodes.get(owner.children[0].ident));
    for (const [index, step] of owner.children.entries()) {
      const node = nodes.get(step.ident);
      if (step.kind === "gateway") {
        for (const [condition, target] of step.routes) flow(node, target === "end" ? end : nodes.get(target), condition);
      } else {
        flow(node, nodes.get(owner.children[index + 1]?.ident) ?? end);
      }
    }
    container.flowElements = elements;
    for (const node of elements) node.$parent = container;
  }
  scope(process, model);
  const { xml, warnings } = await moddle.toXML(root, { format: true });
  if (warnings?.length) throw new Error(warnings.map(w => w.message).join("\n"));
  await readBpmn(xml, availableCalls);
  return xml;
}
