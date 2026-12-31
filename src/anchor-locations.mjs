function ranges(source) {
  const starts = [0];
  for (const match of source.matchAll(/\n/g)) starts.push(match.index + 1);
  return (start, end) => {
    function point(offset) {
      let low = 0;
      let high = starts.length;
      while (high - low > 1) {
        const mid = Math.floor((low + high) / 2);
        if (starts[mid] <= offset) low = mid;
        else high = mid;
      }
      return { line: low + 1, column: offset - starts[low] + 1 };
    }
    const first = point(start);
    const last = point(Math.max(start, end - 1));
    return { ...first, endLine: last.line, endColumn: last.column };
  };
}

export function xmlLocations(source, ids) {
  const entries = new Map();
  const range = ranges(source);
  const stack = [];
  const tags = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<\/?[\w:.-]+(?:[^"'<>]|"[^"]*"|'[^']*')*>/g;
  for (const match of source.matchAll(tags)) {
    const tag = match[0];
    const end = match.index + tag.length;
    if (/^<[!?]/.test(tag)) continue;
    if (tag.startsWith("</")) {
      const parent = stack.pop();
      if (parent?.id) entries.set(parent.id, range(parent.start, end));
      continue;
    }
    const attributes = /\s+([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    const id = [...tag.matchAll(attributes)].find(attribute => attribute[1] === "id");
    const value = id?.[2] ?? id?.[3];
    const anchor = ids.has(value) ? value : undefined;
    if (tag.endsWith("/>")) {
      if (anchor) entries.set(anchor, range(match.index, end));
    } else stack.push({ id: anchor, start: match.index });
  }
  return entries;
}

export function markdownLocations(source, declarations, content = source) {
  const result = new Map();
  const lines = source.split(/\r?\n/);
  const contentLines = content.split(/\r?\n/);
  const byLine = new Map([...declarations].map(([id, line]) => [line, id]));
  let active;
  for (let index = 0; index < lines.length; index++) {
    const line = index + 1;
    const id = byLine.get(line);
    if (id || /^#{1,6}[ \t]/.test(lines[index])) active = id;
    if (!active || !contentLines[index].trim()) continue;
    const found = result.get(active) ?? { line, column: 1 };
    result.set(active, { ...found, endLine: line, endColumn: contentLines[index].length });
  }
  return result;
}

export function adjacentLocations(source, declarations, includeNext) {
  const lines = source.split(/\r?\n/);
  return new Map([...declarations].map(([id, line]) => {
    const endLine = includeNext(lines[line] ?? "") ? line + 1 : line;
    return [id, { line, column: Math.max(1, lines[line - 1].search(/\S/) + 1),
      endLine, endColumn: lines[endLine - 1].length }];
  }));
}

function contains(outer, inner) {
  return (outer.line < inner.line || outer.line === inner.line && outer.column <= inner.column) &&
    (outer.endLine > inner.endLine || outer.endLine === inner.endLine && outer.endColumn >= inner.endColumn);
}

export function anchorAt(positions, line, column) {
  const candidates = [...positions].filter(([, item]) => {
    if (line < item.line || line > item.endLine) return false;
    return column === undefined || (line !== item.line || column >= item.column) &&
      (line !== item.endLine || column <= item.endColumn);
  });
  const exact = candidates.filter(([, outer]) => !candidates.some(([, inner]) =>
    inner !== outer && contains(outer, inner) && !contains(inner, outer)));
  if (exact.length > 1) throw new Error("More than one anchor at this line; specify --column or --id");
  if (!exact.length) throw new Error("No anchor at the requested position");
  return exact[0][0];
}
