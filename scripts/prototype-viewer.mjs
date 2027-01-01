import { splitCommand } from '../src/process-files.mjs';
import { dirname, join } from 'node:path';
import { lstat, readFile, writeFile } from 'node:fs/promises';
import { BpmnModdle } from 'bpmn-moddle';

const [entry, output, mode, historyFile] = process.argv.slice(2);
if (!entry || !output) throw new Error('Usage: node scripts/prototype-viewer.mjs INPUT.bpmn OUTPUT.html [--history REPORT.json | --demo STEPS.json]');

const result = await renderDiagram(entry, mode, historyFile);
await writeFile(output, result.html);

async function renderDiagram(input, mode, historyFile, ancestors = new Set()) {
  const { rootElement, warnings } = await new BpmnModdle().fromXML(await readFile(input, 'utf8'));
  const processes = rootElement.rootElements.filter(element => element.$type === 'bpmn:Process');
  if (warnings.length || processes.length !== 1) {
    throw new Error('The prototype requires one process and resolvable BPMN references.');
  }
  const [definition] = processes;
  const elements = definition.flowElements ?? [];
  const edges = elements.filter(element => element.$type === 'bpmn:SequenceFlow');
  const nodes = elements.filter(element => element.$instanceOf('bpmn:FlowNode'));
  const outgoing = new Map(nodes.map(node => [node, []]));
  for (const edge of edges) {
    if (!outgoing.has(edge.sourceRef) || !outgoing.has(edge.targetRef)) {
      throw new Error(`Unresolved endpoint on ${edge.id}`);
    }
    outgoing.get(edge.sourceRef).push(edge);
  }

  const visited = new Set();
  const active = new Set();
  const returns = new Set();
  // Identify all entries of each cyclic component before ordering its branches.
  const incoming = new Map(nodes.map(node => [node, []]));
  for (const edge of edges) incoming.get(edge.targetRef).push(edge);
  const finished = [];
  function finish(node) {
    if (visited.has(node)) return;
    visited.add(node);
    for (const edge of outgoing.get(node)) finish(edge.targetRef);
    finished.push(node);
  }
  for (const node of nodes) finish(node);
  const component = new Map();
  function assign(node, root) {
    if (component.has(node)) return;
    component.set(node, root);
    for (const edge of incoming.get(node)) assign(edge.sourceRef, root);
  }
  for (const node of finished.reverse()) assign(node, node);
  for (const node of nodes) {
    const internal = edge => component.get(edge.sourceRef) === component.get(node);
    const inputs = incoming.get(node);
    if (inputs.some(edge => !internal(edge))) {
      for (const edge of inputs.filter(internal)) returns.add(edge);
    }
  }
  visited.clear();
  const order = [];
  function visit(node) {
    if (visited.has(node)) return;
    visited.add(node);
    active.add(node);
    for (const edge of outgoing.get(node)) {
      if (returns.has(edge)) continue;
      if (active.has(edge.targetRef)) returns.add(edge);
      else visit(edge.targetRef);
    }
    active.delete(node);
    order.push(node);
  }
  for (const node of nodes.filter(node => node.$type === 'bpmn:StartEvent')) visit(node);
  for (const node of nodes) visit(node);

  const ranks = new Map(nodes.map(node => [node, 0]));
  for (const node of order.reverse()) {
    for (const edge of outgoing.get(node)) {
      if (!returns.has(edge)) {
        ranks.set(edge.targetRef, Math.max(ranks.get(edge.targetRef), ranks.get(node) + 1));
      }
    }
  }

  // Reserve a row for retry work before the successful branch merges.
  for (const node of order) {
    const forward = outgoing.get(node).filter(edge => !returns.has(edge));
    const retry = forward.some(edge => outgoing.get(edge.targetRef).some(next => returns.has(next)));
    for (const { targetRef } of forward) {
      const merge = edges.filter(edge => edge.targetRef === targetRef && !returns.has(edge)).length > 1;
      ranks.set(targetRef, Math.max(ranks.get(targetRef), ranks.get(node) + (retry && merge ? 2 : 1)));
    }
  }

  const layers = Array.from({ length: Math.max(0, ...ranks.values()) + 1 }, () => []);
  for (const node of nodes) (layers[ranks.get(node)] ??= []).push(node);
  const columns = Math.max(1, ...layers.map(layer => layer.length));
  const longForward = edges.filter(edge =>
    !returns.has(edge) && ranks.get(edge.targetRef) - ranks.get(edge.sourceRef) > 1);
  const siblings = edge => outgoing.get(edge.sourceRef).filter(other => other.targetRef === edge.targetRef);
  const parallel = edges.some(edge => siblings(edge).length > 1);
  const leftMargin = (parallel ? 148 : 58) + returns.size * 32;
  const rightMargin = (parallel ? 166 : 58) + longForward.length * 32;
  const center = leftMargin + columns * 171;
  const width = leftMargin + columns * 342 + rightMargin;
  const outgoingSlots = layers.map(() => 0);
  const incomingSlots = layers.map(() => 0);
  const routes = new Map(edges.map(edge => {
    const from = ranks.get(edge.sourceRef);
    const to = ranks.get(edge.targetRef);
    const departureSlot = outgoingSlots[from]++;
    const arrivalSlot = returns.has(edge) || to - from > 1 ? incomingSlots[to]++ : 0;
    return [edge, { from, to, departureSlot, arrivalSlot }];
  }));
  const rowY = [55 + incomingSlots[0] * 9];
  for (let rank = 1; rank < layers.length; rank++) {
    const hasLabel = layers[rank - 1].some(node =>
      outgoing.get(node).some(edge => edge.name && !returns.has(edge)));
    const gap = 100 + outgoingSlots[rank - 1] * 14 + incomingSlots[rank] * 14
      + (hasLabel ? 18 : 0);
    const multiple = layers[rank - 1].some(node => outgoing.get(node).some(edge => siblings(edge).length > 1));
    rowY.push(rowY[rank - 1] + gap + (multiple ? 70 : 0));
  }
  const returnLanes = [...returns];
  const positions = new Map();
  for (const [rank, layer] of layers.entries()) {
    for (const [index, node] of layer.entries()) {
      // Keep a single continuing branch aligned until it reaches a merge.
      const parents = edges.filter(edge => edge.targetRef === node && !returns.has(edge));
      const parent = parents.length === 1 && parents[0].sourceRef;
      const aligned = layer.length === 1 && parent && ranks.get(parent) === rank - 1;
      positions.set(node, {
        x: aligned ? positions.get(parent).x : center + (index - (layer.length - 1) / 2) * 342,
        y: rowY[rank],
      });
    }
  }

  const escape = value => String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);

  function operationLabel(edge) {
    const condition = edge.conditionExpression?.body ?? '';
    const operation = condition.match(/\.operation\s*==\s*"(create|update)"\s+and\s+/)?.[1];
    return { create: '作成', update: '更新' }[operation];
  }

  // Follow a branch to its next decision or merge. A return shows one full loop.
  function segment(edge) {
    if (returns.has(edge)) {
      const queue = [edge.targetRef];
      const previous = new Map([[edge.targetRef, null]]);
      for (const node of queue) {
        if (node === edge.sourceRef) {
          const loop = [edge];
          for (let step = previous.get(node); step; step = previous.get(step.sourceRef)) {
            loop.unshift(step);
          }
          return loop;
        }
        for (const next of outgoing.get(node)) {
          if (previous.has(next.targetRef)) continue;
          previous.set(next.targetRef, next);
          queue.push(next.targetRef);
        }
      }
      return [edge];
    }
    const branch = [edge];
    let node = edge.targetRef;
    while (incoming.get(node).filter(item => !returns.has(item)).length === 1
      && outgoing.get(node).length === 1) {
      const [next] = outgoing.get(node);
      if (returns.has(next)) break;
      branch.push(next);
      node = next.targetRef;
    }
    return branch;
  }

  const choices = edges.map((edge, index) => {
    const selected = segment(edge).map(item => edges.indexOf(item)).join(' ');
    const operation = operationLabel(edge);
    const label = [edge.name, operation].filter(Boolean).join('・');
    const source = edge.sourceRef.name ?? edge.sourceRef.id;
    const target = edge.targetRef.name ?? edge.targetRef.id;
    const description = label ? label + ' → ' + target : source + ' → ' + target;
    const prefix = returns.has(edge) ? '↩ ' : '';
    return `<option value="${index}" data-route="${selected}">${prefix}${escape(description)}</option>`;
  });

  function enableRoutes() {
    const select = document.querySelector('select');
    const links = [...document.querySelectorAll('[data-edge]')];
    const nodes = document.querySelectorAll('[data-node]');
    function highlight() {
      const route = select.selectedOptions[0].dataset.route;
      const indices = new Set(route ? route.split(' ').map(Number) : []);
      const visible = new Set();
      links.forEach((link, index) => {
        const active = indices.has(index);
        link.classList.toggle('muted', !!route && !active);
        link.classList.toggle('active', active);
        if (active) {
          visible.add(link.dataset.from);
          visible.add(link.dataset.to);
        }
      });
      for (const link of links) {
        const outcome = link.querySelector('.outcome');
        if (!outcome) continue;
        const shared = links.some(other => other.classList.contains('active')
          && other.dataset.from === link.dataset.from && other.dataset.to === link.dataset.to);
        outcome.style.opacity = route && !shared ? '0.24' : '1';
      }
      for (const node of nodes) {
        node.classList.toggle('muted', !!route && !visible.has(node.dataset.node));
      }
    }
    select.addEventListener('change', highlight);
    links.forEach((link, index) => link.addEventListener('click', () => {
      select.value = select.value === String(index) ? '' : String(index);
      highlight();
    }));
    document.querySelector('button').addEventListener('click', () => {
      select.value = '';
      highlight();
    });
    highlight();
  }

  const paths = edges.map(edge => {
    const source = positions.get(edge.sourceRef);
    const target = positions.get(edge.targetRef);
    const back = returns.has(edge);
    const { from, to, departureSlot, arrivalSlot } = routes.get(edge);
    const departure = source.y + 53 + departureSlot * 14;
    const arrival = target.y - 53 - arrivalSlot * 14;
    const adjacent = to - from === 1;
    // A clear vertical corridor lets a long edge enter the merge directly.
    const corridor = [source.x, target.x].find(x =>
      layers.slice(from + 1, to).every(row =>
        row.every(node => Math.abs(positions.get(node).x - x) > 140)));
    const lane = back ? 30 + returnLanes.indexOf(edge) * 32 : corridor ?? (width - 30 - longForward.indexOf(edge) * 32);
    const rightReturn = back && target.x > center;
    const side = rightReturn ? 1 : -1;
    const outer = rightReturn ? width - 30 : lane;
    const clearSide = back && layers[to].every(node =>
      side * (positions.get(node).x - target.x) <= 0);
    const group = siblings(edge);
    const slot = group.indexOf(edge);
    const paired = adjacent && group.length === 2 && group.every(item => item.name === edge.name)
      && group.every(operationLabel) && operationLabel(group[0]) !== operationLabel(group[1]);
    const offset = (slot - (group.length - 1) / 2) * 48;
    const startX = source.x + offset;
    const endX = target.x + offset;
    let d;
    let labelX = lane === target.x ? lane + 12 : lane - 12;
    let anchor = lane === target.x ? 'start' : 'end';
    let labelY = (departure + arrival) / 2;
    let caption;
    if (paired) {
      // Give each route its own port. The outer line turns first on either side.
      const direction = Math.sign(target.x - source.x);
      const port = slot === 0 ? -44 : 44;
      const turn = source.y + (direction * port > 0 ? 56 : 80);
      const x = target.x + port;
      const y = target.y - 78;
      d = `M ${source.x + direction * 58 + port * 0.65} ${source.y + 28} V ${turn} H ${x} V ${target.y - 28}`;
      caption = `<rect x="${x - 26}" y="${y - 15}" width="52" height="30" rx="6" class="operation"/>
        <text x="${x}" y="${y + 5}" text-anchor="middle">${operationLabel(edge)}</text>`;
      if (slot === 1) {
        caption += `<text x="${target.x}" y="${y - 35}" text-anchor="middle" class="outcome">${escape(edge.name)}</text>`;
      }
    } else if (clearSide) {
      d = `M ${source.x} ${source.y + 28} V ${departure} H ${outer} V ${target.y} H ${target.x + side * 127}`;
      labelY = (departure + target.y) / 2 - 42;
      labelX = outer - side * 10;
      anchor = rightReturn ? 'end' : 'start';
    } else if (adjacent && !back) {
      d = `M ${startX} ${source.y + 28} V ${departure} H ${endX} V ${target.y - 28}`;
      const left = target.x < source.x;
      anchor = left ? 'end' : 'start';
      const spread = (group.length - 1) * 24 + 12;
      labelX = target.x + (left ? -spread : spread);
      const lastTurn = source.y + 53 + (outgoingSlots[from] - 1) * 14;
      labelY = Math.max(lastTurn + 22, (source.y + target.y) / 2 + 15) + slot * 30;
    } else {
      d = `M ${source.x} ${source.y + 28} V ${departure} H ${lane} V ${arrival} H ${target.x} V ${target.y - 28}`;
    }
    return `<g data-edge="${escape(edge.id)}" data-from="${escape(edge.sourceRef.id)}" data-to="${escape(edge.targetRef.id)}" class="${back ? 'return' : 'forward'}">
      <title>${escape([edge.id, edge.name, edge.conditionExpression?.body].filter(Boolean).join(" · "))}</title>
      <path class="hit" d="${d}"/>
      <path d="${d}" marker-end="url(#arrow)"/>
      ${caption ?? (edge.name ? `<text x="${labelX}" y="${labelY}" text-anchor="${anchor}">${escape(edge.name)}</text>` : '')}
    </g>`;
  });

  // Only project matching process events onto this diagram. Responses stay in the report.
  function visitsFromReport(report) {
    const prefix = definition.id + '#';
    const byId = new Map(edges.map(edge => [edge.id, edge]));
    const steps = [];
    for (const event of report.events) {
      if (!event.key.startsWith(prefix)) continue;
      const id = event.key.slice(prefix.length);
      const edge = byId.get(id);
      if (event.kind === 'start') {
        steps.push({ node: id, edges: [] });
      } else if (event.kind === 'flow' || (event.kind === 'legacy' && edge)) {
        if (!edge || (event.to && event.to !== prefix + edge.targetRef.id)
          || (event.from && event.from !== prefix + edge.sourceRef.id)) {
          throw new Error('History differs from diagram: ' + id);
        }
        if (!steps.length) steps.push({ node: edge.sourceRef.id, edges: [] });
        steps.push({ node: edge.targetRef.id, edges: [id] });
      }
    }
    return steps;
  }


  let player = '';
  if (mode) {
    if (!['--history', '--demo'].includes(mode) || !historyFile) {
      throw new Error('Expected --history REPORT.json or --demo STEPS.json');
    }
    const data = JSON.parse(await readFile(historyFile, 'utf8'));
    const demo = mode === '--demo';
    const steps = demo ? data : visitsFromReport(data);
    if (!steps.length) throw new Error('No visits for ' + definition.id);
    const options = steps.map(({ node, edges: flows, message }, index) => {
      const item = nodes.find(entry => entry.id === node);
      if (!item || flows.some(id => !edges.some(edge => edge.id === id))) {
        throw new Error('Unknown diagram element at step ' + (index + 1));
      }
      const caption = demo ? message : item.name ?? node;
      return `<option data-current="${escape(node)}" data-flows="${escape(flows.join(' '))}">${index + 1}. ${escape(caption)}</option>`;
    });
    player = `<section id="player">
      <button id="replay">${demo ? '模擬履歴' : '実行履歴'}</button>
      <button id="prev" aria-label="前の時点">◀</button>
      <input id="step" type="range" min="1" max="${steps.length}" value="1" aria-label="履歴の時点">
      <button id="next" aria-label="次の時点">▶</button>
      <output id="progress"></output>
      <select id="events" aria-label="履歴一覧">${options.join('')}</select>
    </section>`;
  }

  function enableHistory() {
    const byId = id => document.getElementById(id);
    const slider = byId('step');
    const list = byId('events');
    const nodes = document.querySelectorAll('[data-node]');
    const links = document.querySelectorAll('[data-edge]');
    const replay = byId('replay');
    function reset() {
      replay.setAttribute('aria-pressed', 'false');
      for (const node of nodes) {
        node.classList.remove('current');
        node.querySelector('.count').textContent = '';
      }
    }
    function show(index) {
      slider.value = index;
      const step = Number(slider.value);
      list.selectedIndex = step - 1;
      byId('route').value = '';
      byId('route').dispatchEvent(new Event('change'));
      replay.setAttribute('aria-pressed', 'true');
      byId('prev').disabled = step === 1;
      byId('next').disabled = step === list.length;
      byId('progress').textContent = step + ' / ' + list.length;
      const counts = new Map();
      const passed = new Set();
      for (const option of [...list.options].slice(0, step)) {
        const { current, flows } = option.dataset;
        counts.set(current, (counts.get(current) ?? 0) + 1);
        for (const id of flows.split(' ')) passed.add(id);
      }
      for (const node of nodes) {
        const id = node.dataset.node;
        node.classList.toggle('muted', !counts.has(id));
        node.classList.toggle('current', id === list.selectedOptions[0].dataset.current);
        node.querySelector('.count').textContent = counts.has(id) ? counts.get(id) + '回' : '';
      }
      for (const link of links) {
        const used = passed.has(link.dataset.edge);
        link.classList.toggle('muted', !used);
        link.classList.toggle('active', used);
      }
    }
    byId('route').addEventListener('change', reset);
    byId('all').addEventListener('click', reset);
    for (const link of links) link.addEventListener('click', reset);
    replay.onclick = () => show(slider.value);
    byId('prev').onclick = () => show(Number(slider.value) - 1);
    byId('next').onclick = () => show(Number(slider.value) + 1);
    slider.oninput = () => show(slider.value);
    list.onchange = () => show(list.selectedIndex + 1);
    byId('progress').textContent = '1 / ' + list.length;
    byId('prev').disabled = true;
    byId('next').disabled = list.length === 1;
  }

  // Read split-v1 instructions with the same anchor rules as split-run.
  let model;
  try {
    model = await splitCommand('inspect', input, {});
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('Showing BPMN only:', error.message);
  }

  // Only include regular sibling files explicitly imported by this definition.
  const children = new Map();
  const chain = new Set([...ancestors, definition.id]);
  for (const node of nodes) {
    const id = node.calledElement?.split(':').at(-1);
    if (!id || !/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(id) || chain.has(id) || children.has(id)) continue;
    const reference = rootElement.imports?.find(item => item.location === id + '.bpmn');
    if (!reference) continue;
    const file = join(dirname(input), reference.location);
    try {
      if (!(await lstat(file)).isFile()) continue;
      const child = await renderDiagram(file, undefined, undefined, chain);
      if (child.id !== id || child.namespace !== reference.namespace) throw new Error('Import mismatch');
      children.set(id, child.html);
    } catch (error) {
      console.warn('Unable to include ' + id + ': ' + error.message);
    }
  }

  function childLink(node) {
    if (!node.calledElement) return '';
    const id = node.calledElement.split(':').at(-1);
    const action = children.has(id)
      ? `<button data-child="${escape(id)}">子プロセスを開く →</button>`
      : '<small>この図には未収録</small>';
    return `<h3>呼び出し先</h3><code>${escape(id)}</code><div>${action}</div>`;
  }

  function enableChildren() {
    const dialog = document.getElementById('child-view');
    const frame = dialog.querySelector('iframe');
    const back = dialog.querySelector('button');
    let origin;
    let scroll;
    for (const button of document.querySelectorAll('[data-child]')) {
      button.onclick = () => {
        origin = button;
        scroll = [window.scrollX, window.scrollY];
        const template = document.getElementById('diagram-' + button.dataset.child);
        frame.title = button.closest('article').querySelector('h2').textContent;
        frame.srcdoc = template.content.textContent;
        dialog.showModal();
        back.focus({preventScroll: true});
      };
    }
    back.onclick = () => dialog.close();
    dialog.onclose = () => {
      frame.removeAttribute('srcdoc');
      origin.focus({preventScroll: true});
      window.scrollTo(...scroll);
    };
  }

  function destination(edge) {
    const target = edge.targetRef;
    const label = [edge.name, operationLabel(edge)].filter(Boolean).join('・');
    const condition = edge.conditionExpression?.body;
    return `<li><button data-target="${escape(target.id)}">
      ${returns.has(edge) ? '↩ ' : ''}${escape(target.name ?? target.id)}</button>
      ${label ? `<div>${escape(label)}</div>` : ''}
      ${condition ? `<details><summary>条件式</summary><code>${escape(condition)}</code></details>` : ''}
    </li>`;
  }

  const panels = nodes.map(node => {
    const instruction = model?.instructions[node.id]?.body;
    const contract = model?.contracts[node.id];
    const kind = node.$type.slice(5);
    const role = { UserTask: '人間', ServiceTask: '自動', Task: model ? 'AI' : undefined }[kind];
    const next = outgoing.get(node);
    return `<article data-panel="${escape(node.id)}" hidden>
      <small>${escape([role, kind].filter(Boolean).join(' · '))}</small>
      <h2>${escape(node.name ?? node.id)}</h2>
      <code>${escape(node.id)}</code>
      ${instruction ? `<h3>作業指示</h3><div class="instruction">${escape(instruction)}</div>` : ''}
      ${childLink(node)}
      ${next.length ? `<h3>進む先</h3><ul>${next.map(destination).join('')}</ul>` : ''}
      ${contract && Object.keys(contract).length ? `<details><summary>入出力・実行条件</summary><pre>${escape(JSON.stringify(contract, null, 2))}</pre></details>` : ''}
    </article>`;
  });

  function enableDetails() {
    const panel = document.querySelector('aside');
    const nodes = [...document.querySelectorAll('[data-node]')];
    const close = document.getElementById('close');
    let selected;
    function open(node, follow) {
      selected?.classList.remove('selected');
      selected = node;
      node.classList.add('selected');
      for (const article of panel.querySelectorAll('article')) {
        article.hidden = article.dataset.panel !== node.dataset.node;
      }
      panel.hidden = false;
      panel.scrollTop = 0;
      node.scrollIntoView({block: follow ? 'center' : 'nearest', inline: 'nearest'});
      close.focus({preventScroll: true});
    }
    for (const node of nodes) {
      node.addEventListener('click', () => open(node, false));
      node.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          open(node, false);
        }
      });
    }
    for (const button of panel.querySelectorAll('[data-target]')) {
      button.onclick = () => open(nodes.find(node => node.dataset.node === button.dataset.target), true);
    }
    close.onclick = () => {
      panel.hidden = true;
      selected.classList.remove('selected');
      selected.focus({preventScroll: true});
    };
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !panel.hidden) close.click();
    });
  }

  const shapes = nodes.map(node => {
    const { x, y } = positions.get(node);
    const kind = node.$type.slice(5);
    const name = node.name ?? node.id;
    const lines = [''];
    let units = 0;
    for (const character of name.match(/[a-zA-Z0-9]{1,26}|./gu) ?? []) {
      const size = character.codePointAt(0) < 128 ? character.length : 2;
      if (units + size > 28) {
        lines.push('');
        units = 0;
      }
      if (!character.trim() && !units) continue;
      lines[lines.length - 1] += character;
      units += size;
    }
    if (lines.length === 2 && lines[1].length <= 2 && /^[一-龯ぁ-んァ-ン]+$/u.test(name)) {
      const middle = Math.ceil(name.length / 2);
      const particle = name.slice(middle - 2, middle + 3).search(/[をにでのと]/u);
      const split = particle < 0 ? middle : middle - 1 + particle;
      lines.splice(0, 2, name.slice(0, split), name.slice(split));
    }
    const caption = lines.map((line, index) =>
      `<text text-anchor="middle" y="${index * 18 - (lines.length > 1 ? 10 : 2)}">${escape(line)}</text>`).join('');
    return `<g role="button" tabindex="0" aria-label="${escape(node.name ?? node.id)}" data-node="${escape(node.id)}" transform="translate(${x} ${y})" class="${kind}">
      <title>${escape(node.id)}</title>
      ${player ? '<text class="count" x="134" y="5"></text>' : ''}
      <rect x="-127" y="-28" width="254" height="56" rx="9"/>
      ${caption}
      <text class="kind" text-anchor="middle" y="${lines.length > 1 ? 22 : 17}">${escape(kind)}</text>
    </g>`;
  });
  const title = escape(definition.name ?? definition.id);
  const html = `<!doctype html>
  <html lang="ja"><meta charset="utf-8"><title>${title}</title>
  <style>
  body { margin: 24px; background: #f4f8fb; color: #19354a; font: 16px system-ui; }
  svg { background: white; }
  path { fill: none; stroke: #54748c; stroke-width: 2; }
  .return path { stroke: #ae551c; stroke-dasharray: 6 3; }
  text { fill: #19354a; paint-order: stroke; stroke: white; stroke-width: 4px; }
  rect { fill: white; stroke: #54748c; stroke-width: 2; }
  .UserTask rect { stroke: #279ec5; stroke-width: 3; }
  .operation { fill: #eef6fa; stroke: #9cb9cb; stroke-width: 1; }
  .operation + text { stroke: none; font-size: 14px; }
  .outcome { font-weight: 600; stroke-width: 9px; }
  .kind { font-size: 11px; fill: #406278; }
  header { position: sticky; top: 0; z-index: 1; background: #f4f8fb; }
  #player { display:flex; flex-wrap:wrap; align-items:center; gap:8px; padding-bottom:12px; }
  .current rect { filter: drop-shadow(0 0 4px #eb9018); stroke-width: 4; }
  .count { font-weight:600; fill:#007766; font-size:14px; }
  #replay[aria-pressed="true"] { background:#00695d; color:white; }
  button:disabled { opacity:.4; }
  nav { background: #f4f8fb; padding: 12px 0; display: flex; align-items: center; gap: 12px; }
  select, button { font: inherit; background: white; color: inherit; border: 1px solid #91aaba; border-radius: 6px; padding: 8px; cursor: pointer; }
  select { max-width: 65vw; }
  [data-edge] { cursor: pointer; }
  [data-edge] .hit { stroke: transparent; stroke-width: 14; pointer-events: stroke; }
  .muted > :not(.outcome) { opacity: 0.24; }
  .active path:not(.hit) { stroke: #007766; stroke-width: 3; }
  .active .operation { fill: #cbf5e9; stroke: #007766; }
  [data-edge]:hover path:not(.hit) { stroke: #007766; }
  main { display:flex; align-items:flex-start; gap:18px; }
  .diagram { overflow:auto; max-height:calc(100dvh - 165px); }
  aside { flex:0 0 min(350px, 34vw); box-sizing:border-box; max-height:calc(100dvh - 165px); overflow:auto; background:white; border:1px solid #d8e4ec; border-radius:10px; padding:18px; overflow-wrap:anywhere; line-height:1.55; }
  aside h2 { font-size:20px; margin:8px 0 0; }
  aside h3 { font-size:15px; margin:22px 0 6px; }
  aside small, aside code { color:#46647b; }
  aside ul { list-style:none; padding:0; margin:0; }
  aside li { margin-bottom:14px; }
  aside li button { color:#00695d; text-align:left; border:0; padding:3px 0; text-decoration:underline; }
  aside summary { cursor:pointer; color:#365c77; }
  aside pre, .instruction { white-space:pre-wrap; font-size:14px; }
  #close { float:right; padding:4px 9px; font-size:14px; }
  [data-node] { cursor:pointer; }
  [data-node]:focus-visible, [data-node].selected { outline:3px solid #008473; outline-offset:4px; }
  [data-node].selected > * { opacity:1; }
  @media (max-width:850px) {
    main { flex-direction:column; }
    .diagram { width:100%; }
    main:has(aside:not([hidden])) .diagram { max-height:40dvh; }
    aside { width:100%; flex:auto; max-height:32dvh; }
  }
  [data-child] { margin-top:8px; background:#00695d; color:white; }
  dialog { width:96vw; height:94dvh; max-width:96vw; max-height:94dvh; padding:0; border:0; border-radius:12px; background:#f4f8fb; color:inherit; }
  dialog::backdrop { background:#0b233a88; }
  dialog button { margin:10px 18px; }
  iframe { display:block; width:100%; height:calc(100% - 65px); border:0; }
  body:has(dialog[open]) { overflow:hidden; }
  </style>
  <h1>${title}</h1>
  <header><nav><label for="route">経路</label><select id="route"><option value="">全経路</option>${choices.join('')}</select>
  <button id="all" type="button">全表示</button></nav>${player}</header>
  <main><div class="diagram"><svg aria-label="${title}" width="${width}" height="${(rowY.at(-1) ?? 55) + 75 + (outgoingSlots.at(-1) ?? 0) * 10}">
  <defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
  <polygon points="0 0, 8 4, 0 8" fill="#54748c"/></marker></defs>
  ${paths.join('\n')}
  ${shapes.join('\n')}
  </svg></div>
  <aside hidden aria-label="工程の詳細"><button id="close">閉じる</button>${panels.join('')}</aside></main>
  ${children.size ? `<dialog id="child-view" aria-label="子プロセス">
  <button>← ${title} に戻る</button><iframe sandbox="allow-scripts"></iframe></dialog>
  ${[...children].map(([id, page]) => `<template id="diagram-${escape(id)}">${escape(page)}</template>`).join('')}` : ''}
  <script>${children.size ? '(' + enableChildren.toString() + ')();' : ''}
  (${enableDetails.toString()})();
  (${enableRoutes.toString()})();
  ${player ? '(' + enableHistory.toString() + ')();' : ''}</script></html>\n`;
  return { id: definition.id, namespace: rootElement.targetNamespace, html: html.replace(/[ \t]+$/gm, '') };
}
