let instanceMutants = null;
const instanceMetrics = [
  ["score", "testgen_mutation_score_pct", 1],
  ["cost", "testgen_cost_usd", 2],
  ["time", "testgen_generation_minutes", 2],
];
const modelIcons = {
  claude: "claude",
  deepseek: "deepseek",
  gemini: "gemini",
  gpt: "codex",
};

function instanceModelRow(run, instance) {
  const row = document.createElement("tr");
  const name = document.createElement("th");
  name.scope = "row";
  const link = document.createElement("a");
  link.className = "instance-model-link";
  link.href = run.href;
  if (run.icon) {
    const icon = document.createElement("img");
    icon.src = run.icon;
    icon.alt = "";
    link.append(icon);
  }
  link.append(run.name);
  name.append(link);
  row.append(name);
  for (const [key, , digits] of instanceMetrics) {
    const cell = row.insertCell();
    cell.textContent = run[key] === null ? "—" : run[key].toFixed(digits);
  }
  row.insertCell().append(traceLink(run.slug, instance));
  for (const mutant of instanceMutants?.mutants ?? []) {
    const cell = row.insertCell();
    const names = instanceMutants.runs[run.slug]?.[mutant.id];
    const state = names == null ? 'unavailable' : (names === true || names.length) ? 'killed' : 'survived';
    const result = document.createElement('span');
    result.className = `mutant-result ${state}`;
    result.textContent = state === 'killed' ? '✓' : state === 'survived' ? '×' : '—';
    result.setAttribute('aria-label', `${mutant.id}: ${state}`);
    result.title = `${mutant.id}: ${state}`;
    cell.append(result);
  }
  return row;
}

async function renderInstance() {
  const id = new URLSearchParams(window.location.search).get("id");
  const status = document.querySelector("#instance-status");
  if (!id) {
    status.textContent = "Choose an instance from a model’s results table.";
    return;
  }
  if (typeof modelInstanceData === "undefined") {
    status.textContent = "Instance results could not be loaded.";
    return;
  }

  try {
    instanceMutants = await mutantData(id, true);
    const heading = document.querySelector('#instance-models thead tr');
    for (const mutant of instanceMutants.mutants) {
      const cell = document.createElement('th');
      cell.scope = 'col';
      const killRate = mutantKillRate(instanceMutants, mutant.id);
      cell.className = `mutant-kill-rate kill-rate-${killRate.level}`;
      cell.title = killRate.label;
      const link = document.createElement('a');
      link.textContent = mutant.id;
      link.setAttribute('aria-label', `${mutant.id}: ${killRate.label}`);
      link.href = `mutant.html?${new URLSearchParams({id, mutant: mutant.id})}`;
      cell.append(link);
      heading.append(cell);
    }
  } catch (error) {
    document.querySelector('#mutant-legend').textContent = error.message;
    document.querySelector('#mutant-legend').hidden = false;
  }
  const { fields, runs } = modelInstanceData;
  const idColumn = fields.indexOf("instance_id");
  const modelRuns = [];
  for (const [slug, run] of Object.entries(runs)) {
    const row = run.rows.find((values) => values[idColumn] === id);
    if (!row) continue;
    const [modelName, reasoning] = slug.split("_");
    const provider = modelName.split("-", 1)[0];
    const icon = modelIcons[provider];
    const result = {
      slug,
      name: run.name,
      modelName,
      reasoning,
      icon: icon ? `static/images/logos/${icon}.svg` : null,
      href: `model.html?run=${encodeURIComponent(slug)}`,
    };
    for (const [key, field] of instanceMetrics) result[key] = numericValue(row[fields.indexOf(field)]);
    modelRuns.push(result);
  }
  if (!modelRuns.length) {
    status.textContent = "No results found for this instance.";
    return;
  }

  document.querySelector("#instance-name").textContent = id;
  document.title = `${id} · TestSuiteBench`;
  document.querySelector("#instance-results").hidden = false;
  renderSpecification(document.querySelector("#instance-spec"), instanceMutants?.spec || "Specification could not be loaded.");
  renderResultTable(document.querySelector("#instance-models"), modelRuns, {
    nameKey: "name",
    rowElement: (run) => instanceModelRow(run, id),
  });
  const plotted = modelRuns.filter((run) => instanceMetrics.every(([key]) => run[key] !== null));
  if (plotted.length) renderCostScoreChart(document.querySelector("#cost-score"), plotted, { byInstance: true });
  status.hidden = true;
}

renderInstance();
