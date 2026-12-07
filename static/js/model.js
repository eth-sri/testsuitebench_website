const metrics = [
  { key: "testgen_mutation_score_pct", label: "Mutation score (%)", binWidth: 10, mean: (value) => `${value.toFixed(1)}%` },
  { key: "testgen_cost_usd", label: "Cost ($)", mean: (value) => `$${value.toFixed(2)}` },
  { key: "testgen_generation_minutes", label: "Time (min)", mean: (value) => `${value.toFixed(1)} min` },
];
const columns = [
  [metrics[0].key, 1],
  ["testgen_validity_pct", 1],
  [metrics[1].key, 2],
  [metrics[2].key, 2],
  ["codegen_score_pct", 1],
];
const status = document.querySelector("#model-status");

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

function binWidth(max, count) {
  if (max === 0) return 1;
  const target = max / count;
  const magnitude = 10 ** Math.floor(Math.log10(target));
  const multiplier = [1, 2, 2.5, 5, 10].find((value) => target <= value * magnitude);
  return multiplier * magnitude;
}

function histogram(rows, metric) {
  const values = rows.map((row) => numericValue(row[metric.key])).filter((value) => value !== null);
  const figure = element("figure", "histogram");
  const caption = element("figcaption", "histogram-caption");
  caption.append(element("strong", "", metric.label));
  figure.append(caption);
  if (!values.length) {
    figure.append(element("p", "note", "No values reported."));
    return figure;
  }

  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  caption.append(element("span", "", `Mean ${metric.mean(mean)}`));
  figure.append(element("div", "histogram-axis-label", "Instances"));

  const count = 10;
  const width = metric.binWidth ?? binWidth(Math.max(...values), count);
  const edges = Array.from({ length: count + 1 }, (_, index) => Number((index * width).toPrecision(10)));
  const bins = Array(count).fill(0);
  for (const value of values) {
    const upper = edges.findIndex((edge, index) => index > 0 && value < edge);
    bins[upper === -1 ? count - 1 : upper - 1] += 1;
  }
  const peak = Math.ceil(Math.max(...bins) / 2) * 2;
  const chart = element("div", "histogram-chart");
  chart.setAttribute("role", "img");
  const yTicks = element("div", "histogram-y-ticks");
  for (const tick of [peak, peak / 2, 0]) yTicks.append(element("span", "", tick));
  const bars = element("div", "histogram-bars");
  const descriptions = bins.map((frequency, index) => {
    const lower = edges[index];
    const upper = edges[index + 1];
    const range = index === count - 1 ? `${lower} to ${upper}` : `${lower} to under ${upper}`;
    const description = `${range}\u2009·\u2009${frequency} ${frequency === 1 ? "instance" : "instances"}`;
    const bar = element("div", "histogram-bar");
    bar.style.setProperty("--bar-height", `${100 * frequency / peak}%`);
    bar.title = description;
    bars.append(bar);
    return description;
  });
  chart.setAttribute("aria-label", `${metric.label}. ${descriptions.join("; ")}`);
  const xTicks = element("div", "histogram-x-ticks");
  for (let index = 0; index <= count; index += 2) {
    xTicks.append(element("span", "", edges[index]));
  }
  chart.append(yTicks, bars, xTicks);
  figure.append(chart);
  return figure;
}

function instanceRow(instance, run) {
  const row = element("tr");
  const name = element("th");
  name.scope = "row";
  const link = element("a", "", instance.instance_id);
  link.href = `instance.html?id=${encodeURIComponent(instance.instance_id)}`;
  name.append(link);
  row.append(name);
  for (const [key, digits] of columns) {
    const value = numericValue(instance[key]);
    row.append(element("td", "", value === null ? "—" : value.toFixed(digits)));
  }
  row.insertCell().append(traceLink(run, instance.instance_id));
  return row;
}

function renderModel() {
  const run = new URLSearchParams(window.location.search).get("run");
  if (!run || !/^[a-z0-9][a-z0-9.-]*_[a-z0-9]+$/.test(run)) {
    status.textContent = "Choose a model configuration from the leaderboard.";
    return;
  }
  if (typeof modelInstanceData === "undefined" || !Object.hasOwn(modelInstanceData.runs, run)) {
    status.textContent = "Instance results could not be loaded for this configuration.";
    return;
  }
  const { name, rows: values } = modelInstanceData.runs[run];
  const rows = values.map((row) => Object.fromEntries(modelInstanceData.fields.map((field, index) => [field, row[index]])));
  document.querySelector("#model-name").textContent = name;
  document.title = `${name} · TestSuiteBench`;
  document.querySelector("#histograms").replaceChildren(...metrics.map((metric) => histogram(rows, metric)));
  document.querySelector("#instance-count").textContent = `${rows.length} instances`;
  document.querySelector("#instance-csv").href = `data/${run}.csv`;
  renderResultTable(document.querySelector("#instance-rows").closest("table"), rows, {
    nameKey: "instance_id",
    rowElement: (instance) => instanceRow(instance, run),
  });
  document.querySelector("#model-results").hidden = false;
  status.hidden = true;
}

renderModel();
