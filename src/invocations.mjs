import { createHash, randomUUID } from "node:crypto";
import { validateValues } from "./contract.mjs";

function digest(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

// State represents a sequential caller with distinct, typed call sites.
export function startCalls(model, definitions) {
  if (model.children.some(step => step.kind !== "call" || !step.contract?.call)) {
    throw new Error("expected a sequential typed caller");
  }
  return {
    definition: digest(model),
    children: model.children.map(step => ({
      id: step.ident, target: step.called, definition: digest(definitions.get(step.called)),
      inputs: step.contract.bindings, status: "pending", result: null, question: null, approvals: []
    }))
  };
}

export function verifyCalls(state, model, definitions) {
  const expected = startCalls(model, definitions);
  if (state.definition !== expected.definition || state.children.length !== expected.children.length) throw new Error("caller definition changed");
  for (const [index, frame] of state.children.entries()) {
    const original = expected.children[index];
    if (frame.id !== original.id || frame.target !== original.target || frame.definition !== original.definition || digest(frame.inputs) !== digest(original.inputs)) {
      throw new Error(`invocation changed: ${frame.id}`);
    }
    if (!["pending", "waiting", "complete", "cancelled"].includes(frame.status)) throw new Error("invalid invocation status");
    if (frame.status === "complete") validateValues(model.children[index].contract.outputs, frame.result);
  }
}

export function nextCall(state) {
  const next = state.children.find(frame => frame.status !== "complete");
  return next?.status === "cancelled" ? null : next ?? null;
}

export function completeCall(state, model, definitions, id, outputs) {
  verifyCalls(state, model, definitions);
  const frame = nextCall(state);
  if (!frame || frame.id !== id) throw new Error("unexpected invocation");
  if (frame.status === "waiting" || frame.approvals.at(-1)?.answer === "revise") throw new Error("pending decision");
  const step = model.children.find(item => item.ident === id);
  validateValues(definitions.get(frame.target).contract.outputs, outputs);
  const result = Object.fromEntries(Object.entries(step.contract.returns).map(([local, remote]) => [local, outputs[remote]]));
  validateValues(step.contract.outputs, result);
  frame.result = result;
  frame.status = "complete";
  return result;
}

export function waitForDecision(state, model, definitions, id, question) {
  verifyCalls(state, model, definitions);
  const frame = nextCall(state);
  if (!frame || frame.id !== id || typeof question !== "string" || !question.trim()) throw new Error("invalid pending question");
  // Every newly presented question invalidates previous approval for this invocation.
  frame.question = { id: randomUUID(), text: question };
  frame.status = "waiting";
  return frame.question;
}

export function answerDecision(state, model, definitions, id, questionId, answer) {
  verifyCalls(state, model, definitions);
  const frame = nextCall(state);
  if (!frame || frame.id !== id || frame.status !== "waiting" || frame.question?.id !== questionId) throw new Error("unexpected decision");
  if (!["approve", "revise", "cancel"].includes(answer)) throw new Error("invalid decision");
  frame.approvals.push({ question: frame.question, answer });
  frame.question = null;
  frame.status = answer === "cancel" ? "cancelled" : "pending";
}
