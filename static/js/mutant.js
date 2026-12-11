const detailRuns = [
  ['claude-opus-5-5_high', 'Opus 5.5 (high)'],
  ['gpt-6.2-sol_medium', '6.2 Sol (medium)'],
  ['gemini-4-neon_medium', 'Neon (medium)'],
];
function mutantElement(tag, text) {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
}
function mutantKillRate(data, mutant) {
  const outcomes = Object.values(data.runs).map(run => run[mutant]).filter(value => value != null);
  const killed = outcomes.filter(value => value === true || value.length > 0).length;
  const rate = outcomes.length ? killed / outcomes.length : null;
  const level = rate == null ? 'unknown' : rate >= 0.8 ? 'high' : rate >= 0.5 ? 'medium' : rate >= 0.2 ? 'low' : rate > 0 ? 'rare' : 'zero';
  return { level, label: rate == null ? 'Kill rate unavailable' : `${killed}/${outcomes.length} submissions killed this mutant (${(rate * 100).toFixed(1)}%)` };
}
async function mutantData(id, summary = false) {
  const response = await fetch(`static/data/mutants/${encodeURIComponent(id)}${summary ? ".results" : ""}.json`);
  if (!response.ok) throw new Error('Mutant details could not be loaded.');
  return response.json();
}
async function renderMutant() {
  const params = new URLSearchParams(location.search);
  const id = params.get('id');
  const mutant = params.get('mutant');
  const status = document.querySelector('#mutant-status');
  try {
    const data = await mutantData(id);
    const item = data.mutants.find(m => m.id === mutant);
    if (!item) throw new Error('Mutant not found.');
    const back = document.querySelector('#mutant-back');
    back.href = `instance.html?${new URLSearchParams({id})}`;
    back.textContent = `← ${id}`;
    const title = document.querySelector('h1');
    title.textContent = mutant;
    const killRate = mutantKillRate(data, mutant);
    title.className = `mutant-kill-rate kill-rate-${killRate.level}`;
    title.title = killRate.label;
    document.title = `${mutant} · ${id} · TestSuiteBench`;
    const content = document.querySelector('#mutant-content');
    content.append(mutantElement('h2', 'Intention'), mutantElement('p', item.mutation));
    content.append(mutantElement('h2', 'Mutant diff'));
    const diff = mutantElement('div', 'Loading source diff…');
    diff.className = 'mutant-diff';
    diff.tabIndex = 0;
    diff.setAttribute('role', 'region');
    diff.setAttribute('aria-label', 'Mutant diff');
    content.append(diff);
    content.append(mutantElement('h2', 'Relevant specification'));
    content.append(mutantElement('p', item.target_spec || 'No spec reference recorded.'));
    const relevantSpec = relevantSpecification(data.spec, item.target_spec);
    const specification = document.createElement('div');
    specification.className = 'spec-panel';
    specification.tabIndex = 0;
    specification.setAttribute('role', 'region');
    specification.setAttribute('aria-label', 'Relevant specification');
    renderSpecification(specification, relevantSpec || 'Referenced specification section not found.');
    content.append(specification);
    content.append(mutantElement('h2', 'Targeted test function'));
    if (item.target_test) {
      content.append(mutantElement('p', item.target_test));
      if (item.target_test_description) content.append(mutantElement('p', item.target_test_description));
      if (item.target_test_source) {
        const source = document.createElement('pre');
        source.className = 'test-function-source';
        source.tabIndex = 0;
        source.setAttribute('role', 'region');
        source.setAttribute('aria-label', 'Targeted test function source');
        const code = mutantElement('code', item.target_test_source);
        code.className = 'language-python';
        source.append(code);
        content.append(source);
        if (globalThis.hljs) hljs.highlightElement(code);
      } else {
        content.append(mutantElement('p', 'Function source unavailable.'));
      }
    } else {
      content.append(mutantElement('p', 'N/A'));
    }
    content.append(mutantElement('h2', 'Killing test function examples'));
    for (const [slug, label] of detailRuns) {
      content.append(mutantElement('h3', label));
      const names = data.runs[slug]?.[mutant];
      if (names == null) { content.append(mutantElement('p', 'Results unavailable.')); continue; }
      if (!names.length) { content.append(mutantElement('p', 'N/A')); continue; }
      const functions = new Map();
      for (const name of names) {
        const base = name.split(/\[| \(/, 1)[0].split('@', 1)[0];
        if (!functions.has(base)) functions.set(base, new Set());
        const args = name.match(/\[(.*)\]/s);
        if (args) functions.get(base).add(args[1]);
      }
      for (const [name, args] of functions) {
        const details = document.createElement('details');
        details.append(mutantElement('summary', name + (args.size ? `[${[...args].join(', ')}]` : '')));
        details.append(mutantElement('pre', data.functions[slug]?.[name] || 'Function source unavailable.'));
        content.append(details);
      }
    }
    status.hidden = true;
    try {
      const files = data.overlays[mutant];
      if (!files || !Object.keys(files).length) throw new Error('Source diff unavailable for this mutant.');
      const blocks = [];
      for (const [file, digest] of Object.entries(files)) {
        const root = `https://huggingface.co/datasets/eth-sri/tsb-mutants/resolve/${data.revision}/${encodeURIComponent(id)}/.artifacts/sources`;
        let response = await fetch(`${root}/${digest}.gz`, {credentials: 'omit'});
        if (response.status === 404) response = await fetch(`${root}/${digest.slice(0, 2)}/${digest}.gz`, {credentials: 'omit'});
        if (!response.ok) throw new Error(`Source download failed (HTTP ${response.status}).`);
        const changed = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).text();
        if (!Object.hasOwn(data.originals, file)) throw new Error(`Original source unavailable for ${file}.`);
        const before = data.originals[file].split('\n'), after = changed.split('\n');
        let start = 0, end = 0;
        while (start < before.length && start < after.length && before[start] === after[start]) start++;
        while (end < before.length - start && end < after.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
        const lines = [`--- a/${file}`, `+++ b/${file}`, `@@ -${start + 1},${before.length-start-end} +${start + 1},${after.length-start-end} @@`, ...before.slice(start, before.length-end).map(l => '-' + l), ...after.slice(start, after.length-end).map(l => '+' + l)];
        const block = document.createElement('pre');
        for (const line of lines) {
          const span = mutantElement('span', line + '\n');
          span.className = line.startsWith('+') ? 'diff-added' : line.startsWith('-') ? 'diff-removed' : '';
          block.append(span);
        }
        blocks.push(block);
      }
      diff.replaceChildren(...blocks);
    } catch (error) { diff.textContent = error.message; }
  } catch (error) { status.textContent = error.message; }
}
if (document.querySelector('#mutant-content')) renderMutant();
