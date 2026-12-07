const maxSubmissionTextBytes = 1024 * 1024;
const submissionExcludedDirs = new Set([".git", "__pycache__", ".pytest_cache"]);

function submissionTarReader(stream) {
  const reader = stream.getReader();
  let chunk = new Uint8Array();
  let position = 0;
  return {
    async read(size, keep = true) {
      const result = keep ? new Uint8Array(size) : null;
      for (let offset = 0; offset < size;) {
        if (position === chunk.length) {
          const { value, done } = await reader.read();
          if (done) throw new Error("Incomplete submission archive");
          chunk = value;
          position = 0;
        }
        const length = Math.min(size - offset, chunk.length - position);
        if (result) result.set(chunk.subarray(position, position + length), offset);
        position += length;
        offset += length;
      }
      return result;
    },
    close: () => reader.cancel(),
  };
}

function submissionTarField(bytes, decoder) {
  const zero = bytes.indexOf(0);
  return decoder.decode(zero === -1 ? bytes : bytes.subarray(0, zero));
}

function submissionTarSize(bytes, decoder) {
  if (bytes[0] === 0x80) {
    return bytes.subarray(1).reduce((value, byte) => value * 256 + byte, 0);
  }
  const field = submissionTarField(bytes, decoder).trim();
  return /^[0-7]+$/.test(field) ? Number.parseInt(field, 8) : NaN;
}

function submissionPaxFields(bytes, decoder) {
  const fields = {};
  for (let offset = 0; offset < bytes.length;) {
    const space = bytes.indexOf(32, offset);
    if (space === -1) break;
    const length = Number(decoder.decode(bytes.subarray(offset, space)));
    const end = offset + length;
    if (!Number.isSafeInteger(length) || end <= space + 1 || end > bytes.length) break;
    const record = decoder.decode(bytes.subarray(space + 1, end - 1));
    const equals = record.indexOf("=");
    const key = record.slice(0, equals);
    if (key === "path" || key === "size") fields[key] = record.slice(equals + 1);
    offset = end;
  }
  return fields;
}

function archivedSubmissionPath(name) {
  const parts = name.split("/").filter((part) => part && part !== ".");
  if (name.startsWith("/") || parts.shift() !== "eval" || !parts.length) return null;
  if (parts.includes("..") || parts.some((part) => submissionExcludedDirs.has(part))) return null;
  const path = parts.join("/");
  return path === "results.xml" ? null : path;
}

async function readSubmissionArchive(stream) {
  const reader = submissionTarReader(stream.pipeThrough(new DecompressionStream("gzip")));
  const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
  const textDecoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  const files = new Map();
  let next = {};
  try {
    while (true) {
      const header = await reader.read(512);
      if (header.every((byte) => byte === 0)) return files;
      const type = String.fromCharCode(header[156]);
      const extended = type === "x" || type === "L";
      const size = !extended && next.size !== undefined
        ? Number(next.size)
        : submissionTarSize(header.subarray(124, 136), decoder);
      if (!Number.isSafeInteger(size) || size < 0) throw new Error("Invalid submission archive");
      const name = submissionTarField(header.subarray(0, 100), decoder);
      const prefix = submissionTarField(header.subarray(345, 500), decoder);
      const path = (type === "0" || header[156] === 0)
        ? archivedSubmissionPath(next.path ?? (prefix ? prefix + "/" + name : name))
        : null;
      const bytes = await reader.read(size, size <= maxSubmissionTextBytes && (extended || path !== null));
      await reader.read((512 - size % 512) % 512, false);

      if (extended) {
        if (bytes) {
          const fields = type === "x" ? submissionPaxFields(bytes, decoder) : { path: submissionTarField(bytes, decoder) };
          Object.assign(next, fields);
        }
        continue;
      }
      next = {};
      if (!path) continue;
      let content = null;
      if (bytes && !bytes.includes(0)) {
        try {
          content = textDecoder.decode(bytes);
        } catch {
          // The file is listed, but its contents are not UTF-8 text.
        }
      }
      files.set(path, content);
    }
  } finally {
    await reader.close().catch(() => {});
  }
}

async function loadSubmission(source, trajectoryUrl, instance) {
  const section = document.querySelector("#submission");
  const status = document.querySelector("#submission-status");
  section.hidden = false;
  status.textContent = "Loading submission files from Hugging Face…";
  try {
    const archive = source.testgen_archive_url
      ? new URL(source.testgen_archive_url.replaceAll("{instance_id}", encodeURIComponent(instance)))
      : new URL("tests.tar.gz", trajectoryUrl);
    if (archive.origin !== "https://huggingface.co" || !archive.pathname.startsWith("/datasets/Kazuki1450/")) {
      throw new Error("Unexpected archive URL");
    }
    const response = await fetch(archive, { credentials: "omit" });
    if (response.status === 404) {
      status.textContent = "Hugging Face has no published tests.tar.gz archive for this run.";
      return;
    }
    if (response.status === 401 || response.status === 403) {
      status.textContent = "The Hugging Face submission archive requires access.";
      return;
    }
    if (!response.ok || !response.body) throw new Error("Submission request failed");
    const files = await readSubmissionArchive(response.body);
    renderSubmission(document.querySelector("#trace-files"), files);
    status.hidden = true;
  } catch {
    status.textContent = "The submission archive could not be opened from Hugging Face.";
  }
}

function submissionSourceCode(path, content) {
  const code = traceElement("code", content);
  const filename = path.split("/").pop().toLowerCase();
  const extension = filename.includes(".") ? filename.split(".").pop() : "";
  const language = filename === "gnumakefile" || filename === "makefile" ? "makefile" : extension;
  const highlighter = globalThis.hljs;
  if (language && highlighter?.getLanguage(language)) {
    code.classList.add(`language-${language}`);
    highlighter.highlightElement(code);
    if (code.textContent !== content) code.textContent = content;
  }
  return code;
}

function renderSubmission(container, files) {
  if (!files.size) {
    container.append(traceElement("p", "The archive contains no test-suite files to display."));
    return;
  }
  container.className = "submission-browser";
  const explorer = traceElement("div");
  explorer.className = "submission-explorer";
  explorer.append(traceElement("h3", "Files"));
  const tree = traceElement("ul");
  explorer.append(tree);
  const viewer = traceElement("div");
  viewer.className = "submission-viewer";
  const heading = traceElement("h3");
  const source = traceElement("div");
  source.className = "submission-source";
  source.tabIndex = 0;
  source.setAttribute("role", "region");
  source.setAttribute("aria-label", "Selected file source");
  viewer.append(heading, source);
  container.append(explorer, viewer);

  let selected;
  const buttons = new Map();
  const directories = new Map([["", tree]]);
  for (const path of [...files.keys()].sort()) {
    const parts = path.split("/");
    const name = parts.pop();
    let parent = tree;
    let key = "";
    for (const part of parts) {
      key += part + "/";
      if (!directories.has(key)) {
        const folder = traceElement("li", part);
        const children = traceElement("ul");
        folder.append(children);
        parent.append(folder);
        directories.set(key, children);
      }
      parent = directories.get(key);
    }
    const button = traceElement("button", name);
    button.type = "button";
    button.title = path;
    button.setAttribute("aria-pressed", "false");
    const item = traceElement("li");
    item.append(button);
    parent.append(item);
    buttons.set(path, button);
    button.addEventListener("click", () => selectFile(path));
  }

  function selectFile(path) {
    selected?.setAttribute("aria-pressed", "false");
    selected = buttons.get(path);
    selected.setAttribute("aria-pressed", "true");
    heading.textContent = path;
    const content = files.get(path);
    if (content === null) {
      source.replaceChildren(traceElement("p", "A text preview is available for UTF-8 files up to 1 MiB."));
    } else {
      const code = traceElement("pre");
      code.append(submissionSourceCode(path, content));
      const gutter = traceElement("span", content.split("\n").map((_, index) => index + 1).join("\n"));
      gutter.className = "submission-gutter";
      gutter.setAttribute("aria-hidden", "true");
      const listing = traceElement("div");
      listing.className = "submission-code";
      listing.append(gutter, code);
      source.replaceChildren(listing);
    }
    source.scrollTo(0, 0);
  }

  const paths = [...buttons.keys()];
  const runner = files.get("run.sh") != null ? "run.sh" : null;
  selectFile(runner ?? paths.find((path) => files.get(path) !== null) ?? paths[0]);
}
