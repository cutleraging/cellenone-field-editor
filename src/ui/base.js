var productionMode = "drops";
const $ = (id) => document.getElementById(id);
const fields = Array.from({ length: 16 }, () => new Map());
const state = {
  tab: "target",
  field: 0,
  well: "1A1",
  tool: "paint",
  selected: null,
  history: [],
  bulk: new Set(),
  gesture: null,
};
const geo = () =>
  Object.fromEntries(
    [
      "startX",
      "startY",
      "gapX",
      "gapY",
      "fieldCount",
      "slideCount",
      "cols",
      "rows",
      "pitchX",
      "pitchY",
    ].map((id) => [id, Number($(id).value)]),
  );
const ids = () => {
  const g = geo();
  return Array.from({ length: g.slideCount }, (_, s) =>
    Array.from({ length: g.fieldCount }, (_, p) => s * 4 + p),
  ).flat();
};
const keyParts = (k) => k.split("/").map(Number);
const inGrid = (k) => {
  const [r, c] = keyParts(k),
    g = geo();
  return r >= 1 && c >= 1 && r <= g.rows && c <= g.cols;
};
const visibleSpots = (f) => [...f].filter(([k]) => inGrid(k));
let color = (well) => {
  if (well === "1A1") return "#2685ac";
  const m = well.match(/([A-P])(\d+)$/);
  return m
    ? `hsl(${((m[1].charCodeAt(0) - 65) * 31 + Number(m[2]) * 19) % 360} 57% 46%)`
    : "#2685ac";
};
let toastTimer;
function toast(s) {
  $("toast").textContent = s;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("toast").hidden = true), 3000);
}
function updateStatus() {
  $("undo").disabled = !state.history.length;
  const g = geo();
  $("navContext").textContent =
    `Slide ${Math.floor(state.field / 4) + 1} / ${g.slideCount} · Field ${state.field + 1} / 16`;
  $("footerStatus").textContent =
    `${ids().length} visible fields · ${g.slideCount} slides · ${state.history.length} undo step${state.history.length === 1 ? "" : "s"} · Sample edits only`;
}
function setTab(tab) {
  state.tab = tab;
  for (const t of ["target", "field"]) {
    $(t + "View").hidden = t !== tab;
    $(t + "Tab").classList.toggle("active", t === tab);
    $(t + "Tab").setAttribute("aria-selected", String(t === tab));
  }
  if (tab === "field") {
    renderField();
    requestAnimationFrame(fitField);
  } else renderTarget();
  updateStatus();
}
function selectField(i) {
  state.field = i;
  state.selected = null;
  renderTarget();
  renderField();
  updateStatus();
}
function targetMetrics() {
  const g = geo(),
    available = $("targetScroll").clientWidth;
  return {
    w:
      (Math.max(32, (available - 100 - 12 * g.fieldCount) / g.fieldCount) *
        Number($("targetZoom").value)) /
      100,
    g,
  };
}
function renderTarget() {
  const { w, g } = targetMetrics();
  $("slides").replaceChildren();
  const spanX = Math.max(1, (g.cols - 1) * g.pitchX),
    spanY = Math.max(1, (g.rows - 1) * g.pitchY);
  const h = Math.max(10, w * Math.min(1.45, spanY / spanX));
  for (let s = 0; s < g.slideCount; s++) {
    const row = document.createElement("div");
    row.className = "slide";
    const label = document.createElement("div");
    label.className = "slide-label";
    label.innerHTML = `<strong>Slide ${s + 1}</strong><small>${g.fieldCount} fields</small>`;
    row.append(label);
    const bed = document.createElement("div");
    bed.className = "slide-bed";
    bed.style.gap = "8px";
    bed.style.paddingLeft = "8px";
    bed.style.paddingTop = "8px";
    for (let p = 0; p < g.fieldCount; p++) {
      const i = s * 4 + p;
      const b = document.createElement("button");
      b.className = "field-tile" + (state.field === i ? " selected" : "");
      b.setAttribute("aria-label", `Slide ${s + 1}, Field ${i + 1}`);
      b.setAttribute("aria-pressed", String(state.field === i));
      b.dataset.field = i;
      b.style.width = w + 4 + "px";
      b.title = `Slide ${s + 1}, Field ${i + 1} · ${visibleSpots(fields[i]).length} assigned spots${state.bulk.has(i) ? " · Selected for bulk operation" : ""}`;
      const heading = document.createElement("div");
      heading.className = "tile-head";
      heading.innerHTML = `<span>${w < 60 ? "F" : "Field "}${i + 1}${state.bulk.has(i) ? " ✓" : ""}</span>${w >= 130 ? `<span>${visibleSpots(fields[i]).length} spots</span>` : ""}`;
      b.append(heading);
      const c = document.createElement("canvas");
      c.width = Math.round(w);
      c.height = Math.round(h);
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#e4eff5";
      ctx.fillRect(0, 0, c.width, c.height);
      const dx = c.width / g.cols,
        dy = c.height / g.rows;
      ctx.fillStyle = "#a9c2d1";
      for (let r = 0; r < g.rows; r++)
        for (let col = 0; col < g.cols; col++)
          ctx.fillRect(
            col * dx + dx * 0.3,
            r * dy + dy * 0.3,
            Math.max(0.5, dx * 0.25),
            Math.max(0.5, dy * 0.25),
          );
      for (const [key, spot] of visibleSpots(fields[i])) {
        const [r, col] = keyParts(key);
        ctx.fillStyle = color(spot.well);
        ctx.fillRect(
          (col - 1) * dx,
          (r - 1) * dy,
          Math.max(1, dx * 0.8),
          Math.max(1, dy * 0.8),
        );
      }
      b.append(c);
      b.onclick = () => selectField(i);
      b.ondblclick = () => {
        selectField(i);
        setTab("field");
      };
      bed.append(b);
    }
    row.append(bed);
    $("slides").append(row);
  }
  $("targetSelection").textContent =
    `Slide ${Math.floor(state.field / 4) + 1} · Field ${state.field + 1}`;
  $("targetDimensions").textContent = `${g.cols} × ${g.rows} spots`;
  $("targetCount").textContent =
    `${visibleSpots(fields[state.field]).length} assigned`;
  $("targetZoomLabel").textContent = $("targetZoom").value + "%";

}
function renderPlate() {
  const used = new Set([...fields[state.field].values()].map((s) => s.well));
  $("plate").replaceChildren();
  for (let n = 0; n <= 24; n++)
    for (let a = -1; a < 16; a++) {
      const el = document.createElement(n && a >= 0 ? "button" : "span");
      if (!n || a < 0) {
        el.className = "axis";
        el.textContent = n ? n : a >= 0 ? String.fromCharCode(65 + a) : "";
      } else {
        const well = "1" + String.fromCharCode(65 + a) + n;
        el.className =
          "well" +
          (used.has(well) ? " used" : "") +
          (state.well === well ? " active" : "");
        el.title = well;
        el.setAttribute("aria-label", `Source well ${well}`);
        el.setAttribute("aria-pressed", String(state.well === well));
        el.dataset.well = well;
        el.onclick = () => {
          state.well = well;
          setTool("paint");
          renderPlate();
          $("activeWell").textContent = well;
        };
      }
      $("plate").append(el);
    }
}
function setTool(t) {
  state.tool = t;
  for (const tool of ["paint", "erase", "select"]) {
    $(tool + "Tool").classList.toggle("active", tool === t);
    $(tool + "Tool").setAttribute("aria-pressed", String(tool === t));
  }
  $("fieldCanvas").style.cursor = t === "select" ? "default" : "crosshair";
}
function renderTable() {
  const g = geo(),
    entries =
      $("tableFilter").value === "all"
        ? Array.from(
            { length: g.rows * g.cols },
            (_, i) => `${Math.floor(i / g.cols) + 1}/${(i % g.cols) + 1}`,
          )
        : visibleSpots(fields[state.field])
            .map(([k]) => k)
            .sort((a, b) => {
              const x = keyParts(a),
                y = keyParts(b);
              return x[0] - y[0] || x[1] - y[1];
            });
  const frag = document.createDocumentFragment();
  for (const k of entries) {
    const s = fields[state.field].get(k),
      tr = document.createElement("tr");
    tr.dataset.key = k;
    tr.tabIndex = 0;
    tr.setAttribute(
      "aria-label",
      `Spot ${k}, ${s ? s.well + ", " + s.value + (productionMode === "volume" ? " pL" : " drops") : "empty"}`,
    );
    tr.className = state.selected === k ? "selected" : "";
    for (const text of [k, s?.well || "—", s?.value || "—"]) {
      const td = document.createElement("td");
      td.textContent = text;
      tr.append(td);
    }
    tr.onclick = () => selectSpot(k, true);
    tr.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        selectSpot(k, true);
      }
    };
    frag.append(tr);
  }
  $("assignmentRows").replaceChildren(frag);
}
function selectSpot(k, scroll = false) {
  state.selected = k;
  drawField();
  for (const tr of $("assignmentRows").children)
    tr.classList.toggle("selected", tr.dataset.key === k);
  const s = fields[state.field].get(k);
  $("hover").textContent =
    `Spot ${k} · ${s ? s.well + " · " + s.value + (productionMode === "volume" ? " pL" : " drops") : "empty"}`;
  if (scroll) {
    const [r, c] = keyParts(k),
      z = +$("fieldZoom").value;
    $("gridWrap").scrollTo({
      left: Math.max(0, 40 + (c - 0.5) * z - $("gridWrap").clientWidth / 2),
      top: Math.max(0, 34 + (r - 0.5) * z - $("gridWrap").clientHeight / 2),
      behavior: "smooth",
    });
  }
}
function drawField() {
  const g = geo(),
    z = +$("fieldZoom").value,
    c = $("fieldCanvas"),
    ctx = c.getContext("2d");
  c.width = 40 + g.cols * z + 16;
  c.height = 34 + g.rows * z + 16;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.font = "9px -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.fillStyle = "#58717e";
  for (let col = 1; col <= g.cols; col++)
    if (z >= 12 || col === 1 || col === g.cols || col % 5 === 0)
      ctx.fillText(col, 40 + (col - 0.5) * z, 22);
  for (let r = 1; r <= g.rows; r++) {
    ctx.fillStyle = "#58717e";
    if (z >= 10 || r === 1 || r === g.rows || r % 5 === 0)
      ctx.fillText(r, 23, 34 + (r - 0.5) * z + 3);
    for (let col = 1; col <= g.cols; col++) {
      const s = fields[state.field].get(r + "/" + col),
        x = 40 + (col - 0.5) * z,
        y = 34 + (r - 0.5) * z;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(1, z * 0.34), 0, Math.PI * 2);
      ctx.fillStyle = s ? color(s.well) : "#e1eaf0";
      ctx.fill();
      if (state.selected === r + "/" + col) {
        ctx.strokeStyle = "#df831c";
        ctx.lineWidth = 2;
        ctx.strokeRect(x - z / 2 + 1, y - z / 2 + 1, z - 2, z - 2);
      }
    }
  }
  $("spotSummary").textContent = `${g.rows} rows × ${g.cols} columns`;
}
function renderField() {
  const list = ids();
  $("fieldSelect").replaceChildren(
    ...list.map((i) => {
      const o = document.createElement("option");
      o.value = i;
      o.textContent = `Field ${i + 1}`;
      return o;
    }),
  );
  $("fieldSelect").value = state.field;
  $("fieldTitle").textContent = "Field " + (state.field + 1);
  $("fieldLocation").textContent =
    `Slide ${Math.floor(state.field / 4) + 1} · Position ${(state.field % 4) + 1}`;
  $("activeWell").textContent = state.well;
  $("fieldCountSummary").textContent =
    visibleSpots(fields[state.field]).length + " assigned";
  renderPlate();
  renderTable();
  drawField();
}
function fitField() {
  const g = geo();
  $("fieldZoom").value = Math.max(
    4,
    Math.min(
      22,
      Math.floor(
        Math.min(
          ($("gridWrap").clientWidth - 60) / g.cols,
          ($("gridWrap").clientHeight - 50) / g.rows,
        ),
      ),
    ),
  );
  drawField();
}
function undo() {
  const h = state.history.pop();
  if (!h) return;
  fields[h.field] = new Map(h.before);
  renderField();
  renderTarget();
  updateStatus();
  toast(`Undid edit in Field ${h.field + 1}`);
}
function hit(e) {
  const r = $("fieldCanvas").getBoundingClientRect(),
    g = geo(),
    z = +$("fieldZoom").value;
  const col = Math.floor((e.clientX - r.left - 40) / z) + 1,
    row = Math.floor((e.clientY - r.top - 34) / z) + 1;
  return col >= 1 && col <= g.cols && row >= 1 && row <= g.rows
    ? { row, col, key: row + "/" + col }
    : null;
}
function applySpot(h) {
  if (!h) return;
  const f = fields[state.field];
  if (state.tool === "erase") f.delete(h.key);
  else if (state.tool === "paint")
    f.set(h.key, { well: state.well, value: String(+$("drops").value) });
  state.selected = h.key;
}
function stroke(from, to) {
  if (!to) return;
  if (!from) {
    applySpot(to);
    return;
  }
  const n = Math.max(Math.abs(from.row - to.row), Math.abs(from.col - to.col));
  for (let i = 0; i <= n; i++) {
    const r = Math.round(from.row + (to.row - from.row) * (n ? i / n : 0)),
      c = Math.round(from.col + (to.col - from.col) * (n ? i / n : 0));
    applySpot({ row: r, col: c, key: r + "/" + c });
  }
}
function validDispenseInput() {
  const input = $("drops");
  return input.checkValidity() && Number(input.value) > 0;
}
const canvas = $("fieldCanvas");
canvas.onpointerdown = (e) => {
  if (e.button !== 0) return;
  const h = hit(e);
  if (!h) return;
  if (state.tool === "select") {
    selectSpot(h.key);
    return;
  }
  if (state.tool === "paint" && !validDispenseInput()) {
    toast("Enter a volume greater than zero (pL).");
    return;
  }
  e.preventDefault();
  canvas.setPointerCapture(e.pointerId);
  state.gesture = {
    field: state.field,
    before: [...fields[state.field]].map(([k, v]) => [k, { ...v }]),
    last: h,
  };
  applySpot(h);
  drawField();
};
canvas.onpointermove = (e) => {
  const h = hit(e);
  if (state.gesture) {
    stroke(state.gesture.last, h);
    state.gesture.last = h;
    drawField();
  }
  if (h) {
    const s = fields[state.field].get(h.key);
    $("hover").textContent =
      `Spot ${h.key} · ${s ? s.well + " · " + s.value + (productionMode === "volume" ? " pL" : " drops") : "empty"}`;
  }
};
function finishStroke() {
  const h = state.gesture;
  if (!h) return;
  state.gesture = null;
  if (JSON.stringify(h.before) !== JSON.stringify([...fields[h.field]])) {
    state.history.push({ field: h.field, before: h.before });
    if (state.history.length > 50) state.history.shift();
  }
  renderField();
  renderTarget();
  updateStatus();
}
canvas.onpointerup = finishStroke;
canvas.onpointercancel = finishStroke;
canvas.onlostpointercapture = finishStroke;
$("targetTab").onclick = () => setTab("target");
$("fieldTab").onclick = () => setTab("field");
$("openField").onclick = () => setTab("field");
$("fieldSelect").onchange = (e) => selectField(+e.target.value);
for (const tool of ["paint", "erase", "select"])
  $(tool + "Tool").onclick = () => setTool(tool);
$("undo").onclick = undo;
$("fitField").onclick = fitField;
$("fieldZoom").oninput = drawField;
$("tableFilter").onchange = renderTable;
$("targetZoom").oninput = () => renderTarget();
$("fitTarget").onclick = () => {
  $("targetZoom").value = 100;
  renderTarget();
  const index = Math.floor(state.field / 4);
  for (let i = 0; i < 6; i++) {
    const wrap = $("targetScroll"),
      row = $("slides").children[index];
    const scale = Math.min(
      1,
      (wrap.clientHeight - 30) / row.offsetHeight,
      (wrap.clientWidth - 35) / row.scrollWidth,
    );
    if (scale >= 1) break;
    $("targetZoom").value = Math.max(
      5,
      Math.floor(+$("targetZoom").value * scale),
    );
    renderTarget();
  }
  const wrap = $("targetScroll"),
    row = $("slides").children[index];
  wrap.scrollTo({ top: row.offsetTop - $("slides").offsetTop, left: 0 });
};
for (const id of Object.keys(geo()))
  $(id).onchange = () => {
    const el = $(id);
    if (!el.checkValidity() || el.value === "") {
      el.value = lastSnapshot.geometry[id];
      toast("Enter a value within the displayed range.");
    }
    if (["fieldCount", "slideCount", "cols", "rows"].includes(id))
      el.value = Math.round(+el.value);
    if (!ids().includes(state.field)) state.field = ids()[0];
    state.selected = null;
    renderTarget();
    renderField();
    updateStatus();
  };
document.addEventListener("keydown", (e) => {
  if (
    (e.metaKey || e.ctrlKey) &&
    e.key.toLowerCase() === "z" &&
    !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)
  ) {
    e.preventDefault();
    undo();
  }
});
let resizeTimer;
window.onresize = () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    renderTarget();
    if (state.tab === "field") fitField();
  }, 100);
};
renderTarget();
renderField();
updateStatus();
