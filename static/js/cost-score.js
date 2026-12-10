function renderCostScoreChart(chart, runs, { byInstance = false } = {}) {
  const figure = chart.querySelector("figure");
  const plot = chart.querySelector(".cost-score-plot");
  const metricSwitch = chart.querySelector(".cost-score-switch");
  const canvas = plot.querySelector("canvas");
  const tooltip = chart.querySelector(".cost-score-tooltip");
  const tooltipName = tooltip.querySelector("strong");
  const tooltipMetrics = tooltip.querySelector("span");
  const reasoningLevels = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];
  const modelRuns = new Map();
  for (const run of runs) {
    if (!modelRuns.has(run.modelName)) modelRuns.set(run.modelName, []);
    modelRuns.get(run.modelName).push(run);
  }
  const series = [...modelRuns.values()]
    .map((group) => group.filter((run) => reasoningLevels.includes(run.reasoning)))
    .filter((group) => new Set(group.map((run) => run.reasoning)).size > 1)
    .map((group) => group.sort((a, b) => reasoningLevels.indexOf(a.reasoning) - reasoningLevels.indexOf(b.reasoning)));
  const seriesByRun = new Map(series.flatMap((group) => group.map((run) => [run, group])));

  const minCost = Math.min(...runs.map((run) => run.cost));
  const maxCost = Math.max(...runs.map((run) => run.cost));
  const minScore = Math.floor((Math.min(...runs.map((run) => run.score)) - 2) / 10) * 10;
  const maxScore = Math.ceil((Math.max(...runs.map((run) => run.score)) + 2) / 10) * 10;
  const logMin = Math.log10((minCost || 1) / 1.2);
  const logMax = Math.log10(maxCost * 1.2);
  const minTime = Math.min(...runs.map((run) => run.time));
  const maxTime = Math.max(...runs.map((run) => run.time));
  const logMinTime = Math.log2((minTime || 1) / 1.2);
  const logMaxTime = Math.log2(maxTime * 1.2);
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
      name: byInstance ? "Cost in dollars (log scale)" : "Average cost per instance in dollars (log scale)",
      scale: (cost) => (Math.log10(cost) - logMin) / (logMax - logMin),
      unscale: (fraction) => 10 ** (logMin + fraction * (logMax - logMin)),
      format: (cost) => `$${cost.toFixed(2)}`,
      ticks: costTicks,
    },
    time: {
      name: byInstance ? "Time in minutes (log scale)" : "Average time per instance in minutes (log scale)",
      scale: (time) => (Math.log2(time) - logMinTime) / (logMaxTime - logMinTime),
      unscale: (fraction) => 2 ** (logMinTime + fraction * (logMaxTime - logMinTime)),
      format: (time) => `${time.toFixed(1)} min`,
      ticks: timeTicks,
    },
  };
  for (const [key, min, max] of [["cost", minCost, maxCost], ["time", minTime, maxTime]]) {
    if (min > 0) continue;
    const limit = max * 1.2 || 1;
    const axis = axes[key];
    axis.name = axis.name.replace("log scale", "linear scale");
    axis.scale = (value) => value / limit;
    axis.unscale = (fraction) => fraction * limit;
    axis.ticks = [0, 0.25, 0.5, 0.75, 1].map((fraction) => {
      const value = fraction * limit;
      return [value, axis.format(value)];
    });
  }
  const testOption = metricSwitch.querySelector('input[value="tests"]');
  if (testOption && runs.every((run) => Number.isFinite(run.tests))) {
    const max = Math.max(1, ...runs.map((run) => run.tests)) * 1.04;
    const target = max / 5;
    const magnitude = 10 ** Math.floor(Math.log10(target));
    const step = Math.max(1, magnitude * [1, 2, 2.5, 5, 10].find((value) => value * magnitude >= target));
    const tickCount = Math.ceil(max / step);
    axes.tests = {
      name: "Average generated tests per instance",
      scale: (tests) => tests / (tickCount * step),
      unscale: (fraction) => fraction * tickCount * step,
      format: (tests) => `${tests.toFixed(1)} tests per instance`,
      ticks: Array.from({ length: tickCount + 1 }, (_, index) => [index * step, String(index * step)]),
    };
  } else if (testOption) {
    if (testOption.checked) metricSwitch.querySelector('input[value="cost"]').checked = true;
    testOption.disabled = true;
    testOption.closest("label").hidden = true;
  }
  let metric = metricSwitch.querySelector("input:checked").value;
  let view = { left: 0, top: 0, span: 1 };
  const x = (run) => (axes[metric].scale(run[metric]) - view.left) / view.span;
  const labelHeadroom = byInstance ? 0 : 0.16;
  const baseY = (score) => labelHeadroom + (1 - labelHeadroom) * (maxScore - score) / (maxScore - minScore);
  const y = (score) => (baseY(score) - view.top) / view.span;
  const visible = (run) => x(run) >= 0 && x(run) <= 1 && y(run.score) >= 0 && y(run.score) <= 1;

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

  const scoreStep = byInstance && maxScore - minScore > 60 ? 20 : 10;
  let inspectedPoint;
  let inspectedSeries;
  let inspectionMode;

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
    const run = point && runs[points.indexOf(point)];
    const nextSeries = seriesByRun.get(run);
    if (nextSeries !== inspectedSeries) {
      inspectedSeries = nextSeries;
      points.forEach((marker, index) => {
        marker.classList.toggle("is-connected", nextSeries?.includes(runs[index]) ?? false);
      });
      drawSeries();
    }
    if (point) {
      point.classList.add("is-inspected");
      tooltipName.textContent = run.name;
      tooltipMetrics.textContent = `${axes[metric].format(run[metric])} · ${run.score.toFixed(1)}%`;
      positionTooltip();
    }
  }

  const points = runs.map((run) => {
    const point = document.createElement("a");
    point.href = run.href;
    point.className = "cost-score-point";
    if (run.reasoning) point.dataset.reasoning = run.reasoning;
    point.style.top = `${y(run.score) * 100}%`;
    if (run.icon) {
      const icon = document.createElement("img");
      icon.src = run.icon;
      icon.alt = "";
      point.append(icon);
    }
    plot.append(point);
    return point;
  });

  // Resolve overlapping markers by distance to their centers.
  function nearestPoint(event, marker) {
    let nearest = marker;
    let shortestDistance = Infinity;
    for (const point of points) {
      if (point.hidden) continue;
      const bounds = point.getBoundingClientRect();
      const dx = event.clientX - (bounds.left + bounds.width / 2);
      const dy = event.clientY - (bounds.top + bounds.height / 2);
      const distance = dx * dx + dy * dy;
      if (distance < shortestDistance) {
        nearest = point;
        shortestDistance = distance;
      }
    }
    return nearest;
  }
  plot.addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch") return;
    const marker = event.target.closest(".cost-score-point");
    if (marker) inspect(nearestPoint(event, marker), "hover");
    else if (inspectionMode === "hover") inspect();
  });
  plot.addEventListener("click", (event) => {
    const marker = event.target.closest(".cost-score-point");
    if (!marker || !event.detail || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const nearest = nearestPoint(event, marker);
    if (nearest === marker) return;
    event.preventDefault();
    window.location.assign(nearest.href);
  });
  plot.addEventListener("pointerleave", () => {
    if (inspectionMode === "hover") inspect();
  });
  plot.addEventListener("focusin", (event) => {
    if (event.target.matches(".cost-score-point:focus-visible")) inspect(event.target, "focus");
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

  function crossesLabel([[startX, startY], [endX, endY]], [left, top, right, bottom]) {
    let enter = 0;
    let exit = 1;
    for (const [start, end, min, max] of [[startX, endX, left, right], [startY, endY, top, bottom]]) {
      const change = end - start;
      if (!change) {
        if (start < min || start > max) return false;
        continue;
      }
      const first = (min - start) / change;
      const last = (max - start) / change;
      enter = Math.max(enter, Math.min(first, last));
      exit = Math.min(exit, Math.max(first, last));
    }
    return enter <= exit;
  }

  function drawModelLabels(width, height) {
    const coordinates = new Map(runs.filter(visible).map((run) => [run, [x(run) * width, y(run.score) * height]]));
    const occupied = [...coordinates.values()].map(([left, top]) => [left - 12, top - 12, left + 12, top + 12]);
    const callouts = [];
    const labelHeight = 18;
    context.font = "600 12px system-ui, sans-serif";
    context.textBaseline = "middle";
    const labels = [...modelRuns].map(([name, group]) => ({
      name,
      labelWidth: Math.ceil(context.measureText(name).width) + 6,
      anchors: [...group].filter(visible).sort((a, b) => b.score - a.score).map((run) => coordinates.get(run)),
    })).filter((label) => label.anchors.length).sort((a, b) => a.anchors[0][1] - b.anchors[0][1]);
    for (const { name, labelWidth, anchors } of labels) {
      const placements = [16, 24, 32, 44, 56, 72].flatMap((gap) => anchors.map(([left, top]) => [left, top, gap]));
      const options = placements.flatMap(([left, top, gap]) => {
        const candidates = [
          [left - labelWidth / 2, top - gap - labelHeight],
          [left + gap, top - labelHeight / 2],
          [left - gap - labelWidth, top - labelHeight / 2],
          [left - labelWidth / 2, top + gap],
          [left - labelWidth * 0.8, top - gap - labelHeight],
          [left - labelWidth * 0.2, top - gap - labelHeight],
          [left - labelWidth * 0.8, top + gap],
          [left - labelWidth * 0.2, top + gap],
          [left + gap, top - gap - labelHeight],
          [left - gap - labelWidth, top - gap - labelHeight],
          [left + gap, top + gap],
          [left - gap - labelWidth, top + gap],
        ].map(([labelLeft, labelTop]) => [
          Math.max(2, Math.min(labelLeft, width - labelWidth - 2)),
          Math.max(2, Math.min(labelTop, height - labelHeight - 2)),
        ]);
        return candidates.map(([labelLeft, labelTop]) => {
          const right = labelLeft + labelWidth;
          const bottom = labelTop + labelHeight;
          const box = [labelLeft, labelTop, right, bottom];
          const leader = [[left, top], [Math.max(labelLeft, Math.min(left, right)), Math.max(labelTop, Math.min(top, bottom))]];
          return { box, leader };
        });
      }).filter(({ box: [left, top, right, bottom] }) =>
        right <= width - 2 && bottom <= height - 2
        && !occupied.some(([otherLeft, otherTop, otherRight, otherBottom]) =>
          left < otherRight && right > otherLeft && top < otherBottom && bottom > otherTop));
      const position = options.find(({ box, leader }) =>
        !callouts.some((other) => crossesLabel(leader, other.box) || crossesLabel(other.leader, box))) ?? options[0];
      if (!position) continue;
      occupied.push(position.box);
      callouts.push({ ...position, name });
    }
    context.strokeStyle = "#555";
    context.lineWidth = 1;
    for (const { leader: [start, end] } of callouts) {
      context.beginPath();
      context.moveTo(...start);
      context.lineTo(...end);
      context.stroke();
    }
    for (const { name, box: [left, top, right, bottom] } of callouts) {
      context.fillStyle = "#fff";
      context.fillRect(left, top, right - left, bottom - top);
      context.fillStyle = "#222";
      context.fillText(name, left + 3, top + labelHeight / 2);
    }
  }

  function drawSeries() {
    if (!context) return;
    const { clientWidth: width, clientHeight: height } = canvas;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const groups = inspectedSeries ? [...series.filter((group) => group !== inspectedSeries), inspectedSeries] : series;
    for (const group of groups) {
      const [first, ...rest] = group;
      context.lineWidth = group === inspectedSeries ? 4 : 2;
      context.strokeStyle = "#000";
      context.beginPath();
      context.moveTo(x(first) * width, y(first.score) * height);
      for (const run of rest) context.lineTo(x(run) * width, y(run.score) * height);
      context.stroke();
    }
    if (!byInstance) drawModelLabels(width, height);
  }

  function renderAxis() {
    const axis = axes[metric];
    plot.setAttribute("aria-label", `Mutation score by ${axis.name.toLowerCase()}`);
    const scale = chart.querySelector(".cost-score-scale");
    if (scale) scale.textContent = axis.name;
    plot.querySelectorAll(".cost-score-tick").forEach((tick) => tick.remove());
    const ticks = view.span === 1 ? axis.ticks : Array.from({ length: 5 }, (_, index) => {
      const value = axis.unscale(view.left + view.span * index / 4);
      return [value, metric === "tests" ? value.toFixed(1) : axis.format(value)];
    });
    for (const [value, label] of ticks) {
      const position = (axis.scale(value) - view.left) / view.span;
      if (position >= 0 && position <= 1) addTick("x", position, label);
    }
    const step = scoreStep * view.span;
    for (let score = Math.ceil(minScore / step) * step; score <= maxScore; score += step) {
      if (byInstance && (score < 0 || score > 100)) continue;
      const position = y(score);
      if (position >= 0 && position <= 1) addTick("y", position, Number(score.toFixed(1)));
    }
    points.forEach((point, index) => {
      const run = runs[index];
      point.hidden = !visible(run);
      point.style.left = `${x(run) * 100}%`;
      point.style.top = `${y(run.score) * 100}%`;
      point.setAttribute("aria-label", `View analysis for ${run.name}, ${axis.format(run[metric])}, mutation score ${run.score.toFixed(1)}%`);
    });
    drawSeries();
  }

  metricSwitch.addEventListener("change", (event) => {
    metric = event.target.value;
    view = { left: 0, top: 0, span: 1 };
    inspect();
    renderAxis();
  });

  const controls = document.createElement("div");
  controls.className = "cost-score-zoom";
  controls.setAttribute("role", "group");
  controls.setAttribute("aria-label", "Chart zoom");
  function setView(left, top, span) {
    span = Math.max(0.05, Math.min(1, span));
    view = {
      left: Math.max(0, Math.min(1 - span, left)),
      top: Math.max(0, Math.min(1 - span, top)),
      span,
    };
    inspect();
    renderAxis();
  }
  function zoom(factor, anchorX = 0.5, anchorY = 0.5) {
    const span = Math.max(0.05, Math.min(1, view.span * factor));
    setView(view.left + anchorX * (view.span - span), view.top + anchorY * (view.span - span), span);
  }
  for (const [label, action] of [
    ["Zoom in", () => zoom(0.75)],
    ["Zoom out", () => zoom(1 / 0.75)],
    ["Reset zoom", () => setView(0, 0, 1)],
  ]) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.addEventListener("click", action);
    controls.append(button);
  }
  const hint = document.createElement("span");
  hint.textContent = "Pinch to zoom · drag to pan";
  controls.append(hint);
  figure.before(controls);
  plot.style.touchAction = "none";
  plot.addEventListener("wheel", (event) => {
    if (!event.ctrlKey) return;
    event.preventDefault();
    const rect = plot.getBoundingClientRect();
    const clamp = (value) => Math.max(0, Math.min(1, value));
    // Browsers report trackpad pinch gestures as Ctrl+wheel with small deltas.
    const sensitivity = 0.01;
    const limit = 0.8;
    zoom(Math.exp(Math.max(-limit, Math.min(limit, event.deltaY * sensitivity))),
      clamp((event.clientX - rect.left) / rect.width), clamp((event.clientY - rect.top) / rect.height));
  }, { passive: false });
  let drag;
  plot.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || event.target.closest(".cost-score-point")) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, ...view };
    plot.setPointerCapture(event.pointerId);
    plot.classList.add("is-panning");
  });
  plot.addEventListener("pointermove", (event) => {
    if (!drag || drag.id !== event.pointerId) return;
    const rect = plot.getBoundingClientRect();
    setView(drag.left - (event.clientX - drag.x) / rect.width * drag.span,
      drag.top - (event.clientY - drag.y) / rect.height * drag.span, drag.span);
  });
  function stopDrag(event) {
    if (drag?.id !== event.pointerId) return;
    drag = null;
    plot.classList.remove("is-panning");
  }
  plot.addEventListener("pointerup", stopDrag);
  plot.addEventListener("pointercancel", stopDrag);
  plot.addEventListener("lostpointercapture", stopDrag);

  chart.hidden = false;
  renderAxis();
  if (context) {
    new ResizeObserver(() => {
      drawSeries();
      if (inspectedPoint) positionTooltip();
    }).observe(plot);
  }
}

const leaderboardChart = document.querySelector("#leaderboard #cost-score");
if (leaderboardChart) {
  const instanceData = typeof modelInstanceData === "undefined" ? null : modelInstanceData;
  const testColumn = instanceData?.fields.indexOf("testgen_tests") ?? -1;
  const runs = [...document.querySelectorAll("#leaderboard tbody tr")].map((row) => {
    const model = row.querySelector(".model");
    const name = model.textContent.trim();
    const match = name.match(/^(.*) \(([^()]+)\)$/);
    const href = model.getAttribute("href");
    const slug = new URL(href, document.baseURI).searchParams.get("run");
    const counts = testColumn >= 0
      ? instanceData.runs[slug]?.rows.map((values) => numericValue(values[testColumn])).filter((value) => value !== null)
      : null;
    return {
      name,
      modelName: match?.[1] ?? name,
      reasoning: match?.[2],
      icon: model.querySelector("img").getAttribute("src"),
      href,
      score: Number(row.cells[2].textContent),
      cost: Number(row.cells[4].textContent),
      time: Number(row.cells[5].textContent),
      tests: counts?.length ? counts.reduce((sum, value) => sum + value, 0) / counts.length : null,
    };
  });

  renderCostScoreChart(leaderboardChart, runs);
}
