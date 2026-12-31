import { parse } from "acorn";

export function scriptAnchors(source, file) {
  const comments = [];
  let module;
  try {
    module = parse(source, { ecmaVersion: "latest", sourceType: "module", locations: true, onComment: comments });
  } catch (error) {
    throw new Error(file + ": " + error.message, { cause: error });
  }
  const anchors = new Map();
  const fail = message => { throw new Error(file + ": " + message); };
  for (const comment of comments) {
    if (comment.type !== "Line") continue;
    const match = /^ miku:anchor ([A-Za-z_][\w-]*)[ \t]*$/.exec(comment.value);
    if (!match) continue;
    const id = match[1];
    if (source.slice(comment.start - comment.loc.start.column, comment.start).trim()) {
      fail("anchor " + id + " must start on its own line");
    }
    if (anchors.has(id)) fail("duplicate anchor " + id);
    const item = module.body.find(node => node.start >= comment.end);
    const fn = item?.type === "ExportNamedDeclaration" ? item.declaration : item;
    if (fn?.type !== "FunctionDeclaration" || !fn.id || source.slice(comment.end, item.start).trim()) {
      fail("anchor " + id + " must precede a named top-level function");
    }
    anchors.set(id, {
      name: fn.id.name,
      line: comment.loc.start.line, column: comment.loc.start.column + 1,
      endLine: fn.loc.end.line, endColumn: fn.loc.end.column
    });
  }

  const declaration = module.body.flatMap(node => {
    const item = node.type === "ExportNamedDeclaration" ? node.declaration : undefined;
    return item?.type === "VariableDeclaration" && item.kind === "const" ? item.declarations : [];
  }).find(item => item.id.type === "Identifier" && item.id.name === "handlers");
  if (!declaration && !anchors.size) return anchors;
  if (declaration?.init?.type !== "ObjectExpression") fail("expected export const handlers = { ... }");
  const seen = new Set();
  for (const property of declaration.init.properties) {
    if (property.type !== "Property" || property.computed || property.kind !== "init" || property.value.type !== "Identifier") {
      fail("each handlers entry must map an ID to a named function");
    }
    const id = property.key.type === "Identifier" ? property.key.name : property.key.value;
    if (id === "__proto__" && !property.shorthand) fail("handler ID __proto__ requires a shorthand property");
    if (seen.has(id)) fail("duplicate handler " + id);
    seen.add(id);
    if (anchors.get(id)?.name !== property.value.name) fail("handler " + id + " does not match its anchor");
  }
  for (const id of anchors.keys()) {
    if (!seen.has(id)) fail("anchor " + id + " is missing from handlers");
  }
  return anchors;
}
