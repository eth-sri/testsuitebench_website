const chart = document.querySelector("#cost-score");
const figure = chart.querySelector("figure");
const plot = chart.querySelector(".cost-score-plot");
const metricSwitch = chart.querySelector(".cost-score-switch");
const canvas = plot.querySelector("canvas");
const tooltip = chart.querySelector(".cost-score-tooltip");
const tooltipName = tooltip.querySelector("strong");
const tooltipMetrics = tooltip.querySelector("span");
const runs = [...document.querySelectorAll("#leaderboard tbody tr")].map((row) => {
  const model = row.querySelector(".model");
  const name = model.textContent.trim();
  const match = name.match(/^(.*) \(([^()]+)\)$/);
  return {
    name,
    modelName: match?.[1] ?? name,
    reasoning: match?.[2],
    icon: model.querySelector("img").getAttribute("src"),
    score: Number(row.cells[2].textContent),
    cost: Number(row.cells[4].textContent),
    time: Number(row.cells[5].textContent),
  };
});

const reasoningLevels = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];
const modelRuns = new Map();
for (const run of runs) {
  const effort = reasoningLevels.indexOf(run.reasoning);
  if (effort === -1) continue;
  if (!modelRuns.has(run.modelName)) modelRuns.set(run.modelName, []);
  modelRuns.get(run.modelName).push({ ...run, effort });
}
const series = [...modelRuns.values()]
  .filter((group) => new Set(group.map((run) => run.effort)).size > 1)
  .map((group) => group.sort((a, b) => a.effort - b.effort));

const minCost = Math.min(...runs.map((run) => run.cost));
const maxCost = Math.max(...runs.map((run) => run.cost));
const minScore = Math.floor((Math.min(...runs.map((run) => run.score)) - 2) / 10) * 10;
const maxScore = Math.ceil((Math.max(...runs.map((run) => run.score)) + 2) / 10) * 10;
const logMin = Math.log10(minCost / 1.2);
const logMax = Math.log10(maxCost * 1.2);
const logMinTime = Math.log2(Math.min(...runs.map((run) => run.time)) / 1.2);
const logMaxTime = Math.log2(Math.max(...runs.map((run) => run.time)) * 1.2);
const costTicks = [];
for (let power = Math.floor(logMin); power <= Math.ceil(logMax); power += 1) {
  for (const multiplier of [1, 3]) {
    const cost = multiplier * 10 ** power;
    costTicks.push([cost, `$${cost.toFixed(Math.max(0, -power))}`]);
  }
}
const timeTicks = [];
for (let power = Math.ceil(logMinTime); power <= Math.floor(logMaxTime); power += 1) {
  const time = 2 ** power;
  timeTicks.push([time, `${time} min`]);
}
const axes = {
  cost: {
    name: "Average cost per instance in dollars (log scale)",
    scale: (cost) => (Math.log10(cost) - logMin) / (logMax - logMin),
    format: (cost) => `$${cost.toFixed(2)}`,
    ticks: costTicks,
  },
  time: {
    name: "Average time per instance in minutes (log scale)",
    scale: (time) => (Math.log2(time) - logMinTime) / (logMaxTime - logMinTime),
    format: (time) => `${time.toFixed(1)} min`,
    ticks: timeTicks,
  },
};
let metric = metricSwitch.querySelector("input:checked").value;
const x = (run) => axes[metric].scale(run[metric]);
const y = (score) => (maxScore - score) / (maxScore - minScore);

function addTick(axis, position, label) {
  const tick = document.createElement("div");
  tick.className = `cost-score-tick ${axis}`;
  tick.style[axis === "x" ? "left" : "top"] = `${position * 100}%`;
  tick.setAttribute("aria-hidden", "true");
  const text = document.createElement("span");
  text.textContent = label;
  tick.append(text);
  plot.insertBefore(tick, canvas);
}

for (let score = minScore; score <= maxScore; score += 10) {
  addTick("y", y(score), score);
}
let inspectedPoint;
let inspectionMode;
let pressedPointerType;

function positionTooltip() {
  const marker = inspectedPoint.getBoundingClientRect();
  const origin = plot.getBoundingClientRect();
  const frame = figure.getBoundingClientRect();
  const width = tooltip.offsetWidth;
  const height = tooltip.offsetHeight;
  const gap = 8;
  const leftEdge = Math.max(frame.left + gap, gap);
  const rightEdge = Math.min(frame.right - gap, document.documentElement.clientWidth - gap);
  const bottomEdge = document.documentElement.clientHeight - gap;
  let left = marker.right + gap;
  let top = Math.max(gap, Math.min(marker.top + (marker.height - height) / 2, bottomEdge - height));

  if (left + width > rightEdge) {
    left = marker.left - gap - width;
    if (left < leftEdge) {
      left = Math.max(leftEdge, Math.min(marker.left + (marker.width - width) / 2, rightEdge - width));
      top = marker.top - gap - height;
      if (top < gap) top = marker.bottom + gap;
    }
  }
  tooltip.style.left = `${left - origin.left - plot.clientLeft}px`;
  tooltip.style.top = `${top - origin.top - plot.clientTop}px`;
}

function inspect(point, mode) {
  inspectionMode = mode;
  if (point === inspectedPoint) return;
  inspectedPoint?.classList.remove("is-inspected");
  inspectedPoint = point;
  tooltip.hidden = !point;
  if (point) {
    const run = runs[points.indexOf(point)];
    point.classList.add("is-inspected");
    tooltipName.textContent = run.name;
    tooltipMetrics.textContent = `${axes[metric].format(run[metric])} · ${run.score.toFixed(1)}%`;
    positionTooltip();
  }
}

const points = runs.map((run) => {
  const point = document.createElement("button");
  const icon = document.createElement("img");
  icon.src = run.icon;
  icon.alt = "";
  point.type = "button";
  point.className = "cost-score-point";
  if (run.reasoning) point.dataset.reasoning = run.reasoning;
  point.style.top = `${y(run.score) * 100}%`;
  point.append(icon);
  plot.append(point);
  return point;
});

// Resolve overlapping markers by distance to their centers.
function inspectPointer(event) {
  const marker = event.target.closest(".cost-score-point");
  if (!marker) {
    if (inspectionMode === "hover") inspect();
    return;
  }
  if (event.type === "click" && event.detail === 0) {
    inspect(marker, "focus");
    return;
  }
  if (event.type === "pointermove" && event.pointerType === "touch") return;
  let nearest = marker;
  let shortestDistance = Infinity;
  for (const point of points) {
    const bounds = point.getBoundingClientRect();
    const dx = event.clientX - (bounds.left + bounds.width / 2);
    const dy = event.clientY - (bounds.top + bounds.height / 2);
    const distance = dx * dx + dy * dy;
    if (distance < shortestDistance) {
      nearest = point;
      shortestDistance = distance;
    }
  }
  const tapped = event.type === "click" && (pressedPointerType === "touch" || pressedPointerType === "pen");
  inspect(nearest, tapped ? "tap" : "hover");
}
plot.addEventListener("pointerdown", (event) => { pressedPointerType = event.pointerType; });
plot.addEventListener("pointermove", inspectPointer);
plot.addEventListener("click", inspectPointer);
plot.addEventListener("pointerleave", () => {
  if (inspectionMode === "hover") inspect();
});
plot.addEventListener("focusin", (event) => {
  if (event.target.matches(":focus-visible")) inspect(event.target, "focus");
});
plot.addEventListener("focusout", () => {
  if (inspectionMode === "focus") inspect();
});
document.addEventListener("pointerdown", (event) => {
  if (!event.target.closest(".cost-score-point")) inspect();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") inspect();
});
window.addEventListener("scroll", () => {
  if (inspectedPoint) positionTooltip();
}, { passive: true });

const context = canvas.getContext("2d");
const seriesColors = {
  "claude.svg": "#c56648",
  "codex.svg": "#237c73",
};

function drawSeries() {
  if (!context) return;
  const { clientWidth: width, clientHeight: height } = canvas;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.lineWidth = 2;
  for (const group of series) {
    const [first, ...rest] = group;
    context.strokeStyle = seriesColors[first.icon.split("/").pop()] ?? "#59636e";
    context.beginPath();
    context.moveTo(x(first) * width, y(first.score) * height);
    for (const run of rest) context.lineTo(x(run) * width, y(run.score) * height);
    context.stroke();
  }
}

function renderAxis() {
  const axis = axes[metric];
  plot.setAttribute("aria-label", `Mutation score by ${axis.name.toLowerCase()}`);
  plot.querySelectorAll(".cost-score-tick.x").forEach((tick) => tick.remove());
  for (const [value, label] of axis.ticks) {
    const position = axis.scale(value);
    if (position >= 0 && position <= 1) addTick("x", position, label);
  }
  points.forEach((point, index) => {
    const run = runs[index];
    point.style.left = `${x(run) * 100}%`;
    point.setAttribute("aria-label", `${run.name}, ${axis.format(run[metric])}, mutation score ${run.score.toFixed(1)}%`);
  });
  drawSeries();
}

metricSwitch.addEventListener("change", (event) => {
  metric = event.target.value;
  inspect();
  renderAxis();
});

chart.hidden = false;
renderAxis();
if (context) {
  new ResizeObserver(() => {
    drawSeries();
    if (inspectedPoint) positionTooltip();
  }).observe(plot);
}
