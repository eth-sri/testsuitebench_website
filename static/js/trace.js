const roleLabels = { user: "Task prompt", assistant: "Assistant", tool: "Tool result", system: "System" };
const roleIcons = { user: "📋", assistant: "🤖", "tool-call": "⌨️", tool: "📤", system: "⚙️" };

function traceElement(tag, text) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  return element;
}

function traceBlock(text, label, compact = false) {
  const block = traceElement("pre", text);
  block.tabIndex = 0;
  block.setAttribute("aria-label", label);
  if (compact) block.className = "trace-tool-output";
  return block;
}

function traceEntryHeading(tag, label, role) {
  const heading = traceElement(tag);
  const icon = traceElement("span", roleIcons[role] ?? "💬");
  icon.className = "trace-role-icon";
  icon.setAttribute("aria-hidden", "true");
  heading.append(icon, label);
  return heading;
}

function traceText(value) {
  if (value === null || value === undefined) return "";
  return typeof value === "string" ? value : JSON.stringify(value, null, 2);
}

function toolArguments(call) {
  const value = call.function?.arguments;
  if (typeof value !== "string") return value ?? {};
  try {
    return JSON.parse(value) ?? {};
  } catch {
    return value;
  }
}

function renderTrace(messages) {
  const steps = document.querySelector("#trace-messages");
  const toolNames = new Map();

  for (const message of messages) {
    const body = traceText(message.content);
    const calls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
    if (!body && !calls.length) continue;
    const tool = toolNames.get(message.tool_call_id);
    const title = tool ? `Tool result · ${tool}` : (roleLabels[message.role] ?? message.role ?? "Message");
    const standaloneCall = !body && calls.length === 1;
    const item = traceElement("li");
    const card = traceElement("article");
    const role = !body && calls.length ? "tool-call" : message.role;
    const label = standaloneCall ? `${title} · ${calls[0].function?.name ?? "Tool call"}` : title;
    card.dataset.role = role;
    card.append(traceEntryHeading("h3", label, role));
    if (body) card.append(traceBlock(body, title, message.role === "tool"));
    for (const call of calls) {
      const name = call.function?.name ?? "Tool call";
      const args = toolArguments(call);
      if (call.id) toolNames.set(call.id, name);
      const block = traceBlock(traceText(args.command ?? args.CommandLine ?? args), name);
      if (standaloneCall) {
        card.append(block);
      } else {
        const group = traceElement("div");
        group.className = "trace-call";
        group.dataset.role = "tool-call";
        group.append(traceEntryHeading("h4", name, "tool-call"), block);
        card.append(group);
      }
    }
    item.append(card);
    steps.append(item);
  }
  if (!steps.childElementCount) steps.replaceWith(traceElement("p", "This trajectory contains no recorded messages."));
}

async function fetchTraceJson(url) {
  const response = await fetch(url, { credentials: "omit" });
  if (!response.ok) throw new Error(`Hugging Face returned HTTP ${response.status}`);
  return response.json();
}

async function loadTrace() {
  const params = new URLSearchParams(window.location.search);
  const run = params.get("run");
  const instance = params.get("id");
  const status = document.querySelector("#trace-status");
  const data = typeof modelInstanceData === "undefined" ? null : modelInstanceData;
  const runData = data && Object.hasOwn(data.runs, run) ? data.runs[run] : null;
  const idColumn = data?.fields.indexOf("instance_id");
  if (!runData?.rows.some((row) => row[idColumn] === instance)) {
    status.textContent = "Choose a trace from a model or instance results table.";
    return;
  }
  if (typeof trajectoryIndex === "undefined") {
    status.textContent = "The trajectory index could not be loaded.";
    return;
  }

  const modelLink = document.querySelector("#trace-model");
  modelLink.textContent = runData.name;
  modelLink.href = `model.html?run=${encodeURIComponent(run)}`;
  const instanceLink = document.querySelector("#trace-instance");
  instanceLink.textContent = instance;
  instanceLink.href = `instance.html?id=${encodeURIComponent(instance)}`;
  document.querySelector("#trace-context").hidden = false;
  document.title = `${runData.name} · ${instance} · TestSuiteBench trace`;
  status.textContent = "Loading trace from Hugging Face…";

  try {
    const source = trajectoryIndex.configurations.find((config) =>
      `${config.model.replaceAll("/", "-")}_${config.reasoning}` === run);
    if (!source?.testgen_trajectory_url) {
      status.textContent = "No test-generation trace is listed for this configuration.";
      return;
    }
    const url = new URL(source.testgen_trajectory_url.replaceAll("{instance_id}", encodeURIComponent(instance)));
    if (url.origin !== "https://huggingface.co" || !url.pathname.startsWith("/datasets/Kazuki1450/")) {
      throw new Error("Unexpected source URL");
    }
    const sourceLink = document.querySelector("#trace-source");
    sourceLink.href = url.href;
    sourceLink.textContent = "Raw trace JSON";
    loadSubmission(source, url, instance);
    const trace = await fetchTraceJson(url);
    if (trace.instance_id !== instance || !Array.isArray(trace.messages)) {
      throw new Error("Unexpected trajectory format");
    }
    renderTrace(trace.messages);
    document.querySelector("#trace-results").hidden = false;
    status.hidden = true;
  } catch {
    status.textContent = "The trajectory could not be loaded. Reload to retry, or open the source link.";
  }
}

loadTrace();
