function numericValue(raw) {
  return raw === null || raw === "" || !Number.isFinite(Number(raw)) ? null : Number(raw);
}

function traceLink(run, instance) {
  const link = document.createElement("a");
  link.href = `trace.html?${new URLSearchParams({ run, id: instance })}`;
  link.textContent = "View trace";
  return link;
}

function renderResultTable(table, rows, { nameKey, rowElement }) {
  const body = table.tBodies[0];
  const scrollRegion = table.closest(".table-wrap");
  const buttons = table.querySelectorAll("button[data-sort]");
  const names = new Intl.Collator("en", { numeric: true });
  const compareNames = (a, b) => names.compare(a[nameKey], b[nameKey]);
  let column;
  let direction;

  function sortBy(button, initialDirection = 1) {
    const key = button.dataset.sort;
    direction = key === column ? -direction : initialDirection;
    column = key;
    table.querySelector("[aria-sort]")?.removeAttribute("aria-sort");
    button.closest("th").setAttribute("aria-sort", direction === 1 ? "ascending" : "descending");

    const sorted = [...rows].sort((a, b) => {
      if (key === nameKey) return direction * compareNames(a, b);
      const first = numericValue(a[key]);
      const second = numericValue(b[key]);
      if (first === second) return compareNames(a, b);
      if (first === null) return 1;
      if (second === null) return -1;
      return direction * (first - second);
    });
    body.replaceChildren(...sorted.map(rowElement));
    scrollRegion.scrollTop = 0;
  }

  for (const button of buttons) button.addEventListener("click", () => sortBy(button));
  const initial = table.querySelector("[aria-sort]");
  sortBy(initial.querySelector("button"), initial.getAttribute("aria-sort") === "descending" ? -1 : 1);
}
