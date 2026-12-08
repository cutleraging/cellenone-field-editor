// Editor layout, inspection, and saved view preferences.
const u4 = {
  palette: Object.create(null),
  views: {},
  scope: "current",
  table: false,
  width: 290,
  follow: true,
  showOtherFileSpots: true,
  overTable: false,
  projectId: crypto.randomUUID(),
};
const palette = [
  "#237db5",
  "#d55e32",
  "#248b65",
  "#9764bc",
  "#b38717",
  "#d75a8b",
  "#407988",
  "#805844",
];
color = (w) => {
  if (
    !u4.palette[w] &&
    !r3.wellSelection.has(w) &&
    !fields.some((f) =>
      [...f.values()].some((s) => links(s).some((a) => a.well === w)),
    )
  )
    return "#e4ebf0";
  if (!u4.palette[w]) {
    const i = Object.keys(u4.palette).length;
    u4.palette[w] = palette[i] || `hsl(${(i * 137.50776 + 20) % 360} 60% 42%)`;
  }
  return u4.palette[w];
};
const plateV3 = renderPlate;
function wellAppearance() {
  const used = new Set(
    [...fields[state.field].values()].flatMap((s) =>
      links(s).map((a) => a.well),
    ),
  );
  for (const b of document.querySelectorAll(".well")) {
    const w = b.dataset.well;
    b.style.setProperty(
      "background",
      used.has(w) || r3.wellSelection.has(w) ? color(w) : "#e4ebf0",
      "important",
    );
    b.style.opacity = "1";
  }
}
renderPlate = () => {
  plateV3();
  wellAppearance();
};
const selectWellsV3 = paintWellSelection;
paintWellSelection = () => {
  selectWellsV3();
  wellAppearance();
};
function scopeFields() {
  return [state.field];
}
function scopeName() {
  return "Current field (" + (state.field + 1) + ")";
}
const sourceMenuV3 = sourceMenu;
sourceMenu = (e, w) => {
  sourceMenuV3(e, w);
  const note = document.createElement("div");
  note.className = "menu-scope";
  note.textContent = scopeName();
  menu.prepend(note);
};
const targetMenuShow = showMenu;
showMenu = (e, items) =>
  targetMenuShow(
    e,
    items.map(([label, fn, disabled]) => [
      label
        .replace(/^Copy field$/, "Copy Field " + (state.field + 1))
        .replace(
          /^Cut field \(empty source\)$/,
          "Cut Field " + (state.field + 1),
        )
        .replace(
          /^Copy whole slide$/,
          "Copy Slide " + (Math.floor(state.field / 4) + 1),
        )
        .replace(
          /^Cut whole slide \(empty sources\)$/,
          "Cut Slide " + (Math.floor(state.field / 4) + 1),
        ),
      fn,
      disabled,
    ]),
  );
// More canvas space, a collapsible table, and a keyboard-operable divider.
const layout = document.querySelector(".field-layout"),
  sourcePanel = layout.children[0],
  fieldPanel = layout.children[1];
sourcePanel.id = "sourcePanel";
fieldPanel.id = "fieldPanel";
const divider = document.createElement("div");
divider.id = "panelDivider";
divider.role = "separator";
divider.tabIndex = 0;
divider.setAttribute("aria-label", "Resize source panel");
divider.setAttribute("aria-orientation", "vertical");
layout.insertBefore(divider, fieldPanel);
sourcePanel
  .querySelector(".panel-title")
  .insertAdjacentHTML(
    "afterend",
    '<button id="toggleTable" aria-expanded="false">Show assignment table</button>',
  );
const paintPanel = document.querySelector(".paint-panel");
fieldPanel.insertBefore(paintPanel, fieldPanel.querySelector(".field-actions"));
paintPanel.querySelector(".value-note").hidden = true;
function resizePanels() {
  layout.style.setProperty("--source-width", u4.width + "px");
  sourcePanel.classList.toggle("table-open", u4.table);
  sourcePanel.querySelector(".assignment").hidden = !u4.table;
  $("toggleTable").textContent = u4.table
    ? "Hide assignment table"
    : "Show assignment table";
  $("toggleTable").setAttribute("aria-expanded", String(u4.table));
}
$("toggleTable").onclick = () => {
  u4.table = !u4.table;
  u4.width = u4.table ? 560 : 290;
  resizePanels();
  scheduleRecovery();
};
divider.onpointerdown = (e) => {
  divider.setPointerCapture(e.pointerId);
  const origin = e.clientX,
    width = u4.width;
  divider.onpointermove = (ev) => {
    u4.width = Math.min(
      Math.max(260, width + ev.clientX - origin),
      Math.min(720, innerWidth * 0.6),
    );
    resizePanels();
  };
  divider.onpointerup = () => {
    divider.onpointermove = null;
    scheduleRecovery();
  };
};
divider.onkeydown = (e) => {
  if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
    e.preventDefault();
    u4.width = Math.max(
      260,
      Math.min(720, u4.width + (e.key === "ArrowRight" ? 20 : -20)),
    );
    resizePanels();
    scheduleRecovery();
  }
};
function captureView() {
  if (state.tab === "field")
    u4.views[state.field] = {
      zoom: +$("fieldZoom").value,
      left: $("gridWrap").scrollLeft,
      top: $("gridWrap").scrollTop,
    };
}
function restoreView() {
  const v = u4.views[state.field] || { zoom: 10, left: 0, top: 0 };
  $("fieldZoom").value = v.zoom;
  drawField();
  $("gridWrap").scrollTo(v.left, v.top);
}
const selectFieldV3 = selectField;
selectField = (i) => {
  captureView();
  selectFieldV3(i);
  restoreView();
};
setTab = (t) => {
  captureView();
  state.tab = t;
  for (const n of ["target", "field", "review"]) {
    $(n + "View").hidden = n !== t;
    $(n + "Tab").classList.toggle("active", n === t);
    $(n + "Tab").setAttribute("aria-selected", String(n === t));
  }
  window.scrollTo(0, 0);
  if (t === "review") renderReview();
  else if (t === "field") {
    renderField();
    requestAnimationFrame(restoreView);
  } else renderTarget();
  updateStatus();
};
$("fieldZoom").addEventListener("input", () => {
  captureView();
  scheduleRecovery();
});
$("gridWrap").addEventListener("scroll", captureView);
$("fitField").addEventListener("click", captureView);
// Inspector separates position totals from individual dispense links.
fieldPanel.insertAdjacentHTML(
  "beforeend",
  '<div id="selectionInspector"><div id="selectionSummary">Select a spot or window to inspect</div><div id="inspectorBody"></div></div>',
);
function inspector() {
  const keys = selectedKeys(),
    spots = keys.map((k) => ({ key: k, s: fields[state.field].get(k) })),
    ls = spots.flatMap((p) => links(p.s)),
    wells = [...new Set(ls.map((l) => l.well))];
  $("selectionSummary").textContent = keys.length
    ? `${keys.length} positions · ${ls.length} dispense links · ${wells.length} source wells · ${ls.reduce((n, l) => n + Number(l.value), 0)} drops`
    : "Select a spot or drag a window";
  $("inspectorBody").replaceChildren();
  if (keys.length === 1) {
    const key = keys[0],
      a = links(fields[state.field].get(key));
    for (const [i, l] of a.entries()) {
      const row = document.createElement("div");
      row.className = "inspector-link";
      const sw = document.createElement("span");
      sw.className = "link-dot";
      sw.style.background = color(l.well);
      const well = document.createElement("input");
      well.value = l.well;
      well.setAttribute("aria-label", "Source well for dispense " + (i + 1));
      const value = document.createElement("input");
      value.type = "number";
      value.min = "0";
      value.step = productionMode === "volume" ? "any" : "1";
      value.readOnly = productionMode !== "volume";
      value.value = l.value;
      value.setAttribute("aria-label", (productionMode === "volume" ? "Volume in pL" : "Drops") + " for dispense " + (i + 1));
      const save = document.createElement("button");
      save.textContent = "Update";
      save.onclick = () => {
        const w = well.value.trim().toUpperCase();
        if (!wellOnPlate(w) || (productionMode === "volume" && !(Number(value.value) > 0)))
          return toast("Enter a valid source well and a volume greater than zero (pL).");
        change("Edit dispense link", () => {
          const all = links(fields[state.field].get(key));
          all[i] = { well: w, value: productionMode === "volume" ? value.value : l.value };
          fields[state.field].set(key, pack(all));
        });
      };
      const del = document.createElement("button");
      del.textContent = "Remove";
      del.onclick = () =>
        change("Remove dispense link", () => {
          const remaining = pack(
            links(fields[state.field].get(key)).filter((_, j) => j !== i),
          );
          if (remaining) fields[state.field].set(key, remaining);
          else fields[state.field].delete(key);
        });
      row.append(sw, well, value, save, del);
      $("inspectorBody").append(row);
    }
  } else if (keys.length) {
    const values = [...new Set(ls.map((l) => l.value))];
    const p = document.createElement("p");
    p.className = "sub";
    p.textContent = `Source: ${wells.length === 1 ? wells[0] : "Mixed"} · ${productionMode === "volume" ? "pL" : "Drops"} / dispense: ${values.length === 1 ? values[0] : "Mixed"}`;
    $("inspectorBody").append(p);
  }
  if (keys.length) {
    for (const [text, add] of [
      ["Replace links with selected well", false],
      ["Add dispenses from selected well", true],
    ]) {
      const b = document.createElement("button");
      b.textContent = text;
      b.onclick = () => {
        if (!validDispenseInput()) return toast(dispenseInputMessage());
        change(text, () => {
          for (const k of keys) {
            const added = dispenseLinks(state.well);
            fields[state.field].set(
              k,
              pack(add ? [...links(fields[state.field].get(k)), ...added] : added),
            );
          }
        });
      };
      $("inspectorBody").append(b);
    }
  }
}
const drawV3 = drawField;
let inspectorSignature = "";
drawField = () => {
  drawV3();
  if (!$("selectionInspector")) return;
  const sig = JSON.stringify([
    state.field,
    v2.rect,
    selectedKeys().map((k) => fields[state.field].get(k)),
    state.well,
  ]);
  if (sig !== inspectorSignature) {
    inspectorSignature = sig;
    inspector();
  }
};
// Hover highlight is immediate; table following waits and never interrupts table use.
$("tableFilter").insertAdjacentHTML(
  "afterend",
  '<label class="follow-label"><input id="followHover" type="checkbox" checked> Follow hover</label>',
);
$("followHover").onchange = () => (u4.follow = $("followHover").checked);
$("tableScroll").onpointerenter = () => (u4.overTable = true);
$("tableScroll").onpointerleave = () => (u4.overTable = false);
const followV3 = linkHover;
let followTimer;
linkHover = (key) => {
  clearTimeout(followTimer);
  v2.hoverKey = key;
  v2.hoverWell = null;
  const ws = new Set(links(fields[state.field].get(key)).map((l) => l.well));
  document
    .querySelectorAll(".well")
    .forEach((b) => b.classList.toggle("linked", ws.has(b.dataset.well)));
  document
    .querySelectorAll("#assignmentRows .hovered")
    .forEach((r) => r.classList.remove("hovered"));
  const row = [...$("assignmentRows").children].find(
    (r) => r.dataset.key === key,
  );
  if (row) row.classList.add("hovered");
  if (key)
    $("hover").textContent =
      `Spot ${key} · ${fmt(fields[state.field].get(key))} · ${dropsAt(fields[state.field].get(key))} ${productionMode === "volume" ? "pL" : "drops"}`;
  drawField();
  if (key && u4.follow && !u4.overTable)
    followTimer = setTimeout(() => {
      if (u4.follow && !u4.overTable && v2.hoverKey === key) followV3(key);
    }, 200);
};
// Compact Review; keep only status, totals, identical groups and findings open.
for (const panel of document.querySelectorAll("#reviewView>.review-panel")) {
  const title = panel.querySelector("h3");
  if (!title || title.textContent === "Checks before export" || panel.contains($("wellTotals"))) continue;
  const details = document.createElement("details"),
    summary = document.createElement("summary");
  summary.textContent = title.textContent;
  summary.id = title.id;
  details.append(summary);
  title.remove();
  while (panel.firstChild) details.append(panel.firstChild);
  panel.append(details);
  if (summary.textContent.includes("Inspect")) details.open = true;
}
const groupBox = $("identicalGroups");
groupBox.insertAdjacentHTML(
  "afterend",
  '<div class="row"><label>Compare fields <select id="compareA"></select> with <select id="compareB"></select></label><button id="compareFields">Compare</button><span id="comparisonResult" class="sub"></span></div>',
);
const reviewV3 = renderReview;
renderReview = () => {
  reviewV3();
  for (const id of ["compareA", "compareB"]) {
    const chosen = $(id).value;
    $(id).replaceChildren(
      ...ids().map((fi) => {
        const o = document.createElement("option");
        o.value = fi;
        o.textContent = "Field " + (fi + 1);
        return o;
      }),
    );
    if (chosen) $(id).value = chosen;
  }
};
$("compareFields").onclick = () => {
  const a = +$("compareA").value,
    b = +$("compareB").value,
    rows = [];
  for (const key of new Set([...fields[a].keys(), ...fields[b].keys()])) {
    const x = fields[a].get(key),
      y = fields[b].get(key);
    if (!same(x, y)) rows.push({ fi: b, key, before: fmt(x), after: fmt(y) });
  }
  $("comparisonResult").textContent = rows.length
    ? rows.length + " differing positions"
    : "Identical assignments";
  showRows(rows, `Field ${a + 1} versus Field ${b + 1}`);
};
const showRowsV3 = showRows;
showRows = (rows, title) => {
  const d = $("reviewInspectorTitle").closest("details");
  if (d) d.open = true;
  showRowsV3(rows, title);
};
$("editStatus").insertAdjacentHTML(
  "afterend",
  '<span id="recoveryStatus" class="sub">Local recovery ready</span>',
);
let recoveryTimer;
function projectMetadata() {
  captureView();
  return {
    projectId: u4.projectId,
    palette: u4.palette,
    views: u4.views,
    table: u4.table,
    width: u4.width,
    follow: u4.follow,
    showOtherFileSpots: u4.showOtherFileSpots,
  };
}
function restoreMetadata(m) {
  if (!m) return;
  const savedPalette = Object.create(null);
  for (const [well, color] of Object.entries(m.palette || {}))
    if (typeof color === "string" && CSS.supports("color", color)) savedPalette[well] = color;
  Object.assign(u4, {
    projectId: m.projectId || u4.projectId,
    palette: savedPalette,
    views: m.views || {},
    scope: m.scope || "current",
    table: !!m.table,
    width: Number.isFinite(m.width) ? Math.max(260, Math.min(720, m.width)) : 290,
    follow: m.follow !== false,
    showOtherFileSpots: m.showOtherFileSpots !== false,
  });
  $("followHover").checked = u4.follow;
  resizePanels();
}
function scheduleRecovery() {
  clearTimeout(recoveryTimer);
  recoveryTimer = setTimeout(saveRecovery, 500);
}
const recordV3 = record;
record = (name) => {
  recordV3(name);
  if (r3.history.length > 100) r3.history.splice(0, r3.history.length - 100);
  scheduleRecovery();
};
const undoV3 = undo,
  redoV3 = redo;
undo = () => {
  undoV3();
  scheduleRecovery();
};
redo = () => {
  redoV3();
  scheduleRecovery();
};
$("redo").onclick = redo;
resizePanels();

refresh();

let fieldAnchor = state.field;
function selectedTargetFields() {
  return [...state.bulk].filter((fi) => ids().includes(fi));
}
function selectTargetField(fi, shift = false) {
  const visible = ids();
  if (shift) {
    const a = visible.indexOf(fieldAnchor),
      b = visible.indexOf(fi);
    state.bulk = new Set(
      visible.slice(Math.min(a < 0 ? b : a, b), Math.max(a < 0 ? b : a, b) + 1),
    );
  } else {
    state.bulk = new Set([fi]);
    fieldAnchor = fi;
  }
  selectField(fi);
}
function clearTargetFields(list) {
  change(
    list.length === 1
      ? "Clear Field " + (list[0] + 1)
      : "Clear " + list.length + " selected fields",
    () => list.forEach((fi) => fields[fi].clear()),
  );
}
function pasteToTargetFields(list) {
  if (r3.clipboard?.kind !== "field") return;
  replaceTargetFields(`Paste field into ${list.length} selected fields`,
    list.map((slot) => ({ slot, entries: r3.clipboard.data[0] })));
}
const targetUsability = renderTarget;
renderTarget = () => {
  targetUsability();
  for (const b of document.querySelectorAll(".field-tile")) {
    const fi = +b.dataset.field;
    b.classList.toggle("bulk-selected", state.bulk.has(fi));
    b.onclick = (e) => selectTargetField(fi, e.shiftKey);
    b.oncontextmenu = (e) => {
      if (!state.bulk.has(fi)) selectTargetField(fi);
      else selectField(fi);
      const list = selectedTargetFields();
      showMenu(e, [
        ["Copy Field " + (fi + 1), () => targetCopy("field")],
        ["Cut Field " + (fi + 1), () => targetCopy("field", true)],
        [
          "Delete all spots in Field " + (fi + 1),
          () => clearTargetFields([fi]),
        ],
        ...(list.length > 1
          ? [
              [
                `Delete all spots in ${list.length} selected fields`,
                () => clearTargetFields(list),
              ],
              [
                `Paste copied field into ${list.length} selected fields`,
                () => pasteToTargetFields(list),
                r3.clipboard?.kind !== "field",
              ],
            ]
          : []),
        [
          "Paste field here",
          () => targetPaste("field"),
          r3.clipboard?.kind !== "field",
        ],
        ["Copy Slide " + (Math.floor(fi / 4) + 1), () => targetCopy("slide")],
        [
          "Cut Slide " + (Math.floor(fi / 4) + 1),
          () => targetCopy("slide", true),
        ],
        [
          "Paste slide here",
          () => targetPaste("slide"),
          r3.clipboard?.kind !== "slide",
        ],
      ]);
    };
  }
  const hint = $("targetHint");
  hint.textContent =
    "Shift-click to select a range · right-click to copy, paste, or clear";
};
renderTarget();
