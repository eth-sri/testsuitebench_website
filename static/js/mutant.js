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
  const response = await fetch(`static/data/mutants/${encodeURIComponent(id)}${summary ? ".results" : ""}.json?v=3`);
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
    content.append(mutantElement('h2', 'The reference test that kills this mutant'));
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
    content.append(mutantElement('h2', 'Example submissions that killed this mutant'));
    for (const [slug, label] of data.detail_runs ?? []) {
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
        const source = mutantElement('pre');
        source.className = 'test-function-source';
        source.tabIndex = 0;
        const functionSource = data.functions[slug]?.[name];
        const code = mutantElement('code', functionSource || 'Function source unavailable.');
        code.className = 'language-python';
        source.append(code);
        details.append(source);
        content.append(details);
        if (functionSource && globalThis.hljs) hljs.highlightElement(code);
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
        const original = data.originals[file];
        const lines = Diff.createTwoFilesPatch(
          original === null ? '/dev/null' : `a/${file}`, `b/${file}`, original ?? '', changed, '', '', { context: 3 }
        ).trimEnd().split('\n');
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
