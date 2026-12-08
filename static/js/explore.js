function bestInstanceScores({ fields, runs }) {
  const idColumn = fields.indexOf("instance_id");
  const scoreColumn = fields.indexOf("testgen_mutation_score_pct");
  const best = new Map();
  for (const { rows } of Object.values(runs)) {
    for (const row of rows) {
      const id = row[idColumn];
      const score = numericValue(row[scoreColumn]);
      const previous = best.get(id) ?? null;
      best.set(id, score === null ? previous : Math.max(previous ?? score, score));
    }
  }
  return [...best].sort(([leftId, leftScore], [rightId, rightScore]) =>
    (leftScore ?? Infinity) - (rightScore ?? Infinity) || leftId.localeCompare(rightId));
}

function renderExplore() {
  const instances = typeof modelInstanceData === "undefined" ? [] : bestInstanceScores(modelInstanceData);
  if (!instances.length) {
    const status = document.querySelector("#explore-status");
    status.textContent = "Benchmark tasks could not be loaded.";
    status.hidden = false;
    return;
  }

  const items = instances.map(([id, score]) => {
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.className = "explore-card";
    link.href = `instance.html?id=${encodeURIComponent(id)}`;
    link.title = id;
    const name = document.createElement("strong");
    name.textContent = id.replace("__", "/").replace(/\.[0-9a-f]+$/i, "");
    const label = document.createElement("span");
    label.textContent = score === null ? "No score reported" : `Best: ${score.toFixed(1)}%`;
    if (score !== null) link.style.setProperty("--explore-hue", 8 + score * 1.32);
    link.append(name, label);
    item.append(link);
    return item;
  });
  const grid = document.querySelector("#explore-grid");
  grid.replaceChildren(...items);
  grid.parentElement.hidden = false;
}

renderExplore();
