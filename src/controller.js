/* Application boundary: instrument documents/layers, projects and verified export.
   View modules retain the reviewed canvas/selection interactions. */
const app = {
  layers: [],
  activeId: null,
  exportSelection: "all",
  experiment: null,
  compareIds: new Set(),
  experimentRevision: 0,
  lastReport: null,
};
const currentLayer = () => app.layers.find((l) => l.id === app.activeId);
const cloneSlots = () =>
  fields.map((f) => new Map([...f].map(([k, s]) => [k, clone(s)])));
function nativeGeometry() {
  const g = geo(),
    layer = currentLayer(),
    old = layer.document.geometry;
  const list = (axis, n, input, original) => {
    const custom = $("nativeGap" + axis)?.value.trim();
    if (custom) {
      const a = custom
        .split(/[\/,\s]+/)
        .filter(Boolean)
        .map(Number);
      if (a.length < n || a.some((v) => !Number.isFinite(v) || v < 0))
        throw Error(
          axis + " gaps must have one non-negative value per field/slide.",
        );
      return a;
    }
    if (input === original?.[0])
      return Array.from(
        { length: n },
        (_, i) => original[i] ?? original.at(-1),
      );
    return Array(n).fill(input);
  };
  return {
    fieldsX: g.fieldCount,
    fieldsY: g.slideCount,
    rows: g.rows,
    cols: g.cols,
    pitchFirst: g.pitchX,
    pitchSecond: g.pitchY,
    startLeft: g.startX,
    startUp: g.startY,
    gapsX: list("X", g.fieldCount, g.gapX, old.gapsX),
    gapsY: list("Y", g.slideCount, g.gapY, old.gapsY),
  };
}
function syncLayer() {
  const l = currentLayer();
  if (!l) return;
  l.document = FieldProject.fromSlots(l.document, fields, nativeGeometry());
  l.viewState = { ...baseSnapshot(), bulk: [...state.bulk] };
  l.comparison = clone(r3.baseline);
}
function installGeometry(doc) {
  const g = doc.geometry;
  for (const [id, n] of Object.entries({
    fieldCount: g.fieldsX,
    slideCount: g.fieldsY,
    rows: g.rows,
    cols: g.cols,
    pitchX: g.pitchFirst,
    pitchY: g.pitchSecond,
    startX: g.startLeft,
    startY: g.startUp,
    gapX: g.gapsX?.[0] ?? 0,
    gapY: g.gapsY?.[0] ?? 0,
  }))
    $(id).value = n;
  if ($("nativeGapX")) {
    $("nativeGapX").value = g.gapsX?.join(" / ") || "";
    $("nativeGapY").value = g.gapsY?.join(" / ") || "";
  }
}
const baseSnapshot = snapshot,
  baseRestore = restore;
snapshot = () => ({
  ...baseSnapshot(),
  layerId: app.activeId,
  nativeGaps: [$("nativeGapX")?.value || "", $("nativeGapY")?.value || ""],
  exportSelection: app.exportSelection,
  bulk: [...state.bulk],
  mode: currentLayer()?.document.mode,
});
restore = (s) => {
  const nextLayer = app.layers.find((layer) => layer.id === s.layerId);
  if (nextLayer && nextLayer !== currentLayer()) {
    syncLayer();
    app.activeId = nextLayer.id;
    r3.baseline = clone(nextLayer.comparison || nextLayer.originalState || s);
    r3.findings = [];
    r3.reviewRevision = -1;
  }
  if (s.mode && currentLayer()) currentLayer().document.mode = s.mode;
  baseRestore(s);
  productionMode = currentLayer()?.document.mode || "drops";
  if (s.nativeGaps && $("nativeGapX"))
    [$("nativeGapX").value, $("nativeGapY").value] = s.nativeGaps;
  app.exportSelection = s.exportSelection || "all";
  state.bulk = new Set(s.bulk || currentLayer()?.viewState?.bulk || []);
  selection.keys.clear();
  app.lastReport = null;
  syncSourceWellSelection();
  if ($("activeFilename")) updateFileUI();
};
function syncSourceWellSelection() {
  if (!wellOnPlate(state.well)) state.well = "1A1";
  r3.wellSelection = new Set([...r3.wellSelection].filter(wellOnPlate));
  if (!r3.wellSelection.size) r3.wellSelection.add(state.well);
  else if (!r3.wellSelection.has(state.well)) state.well = [...r3.wellSelection][0];
}

function activate(id) {
  if (app.activeId === id) return;
  syncLayer();
  app.activeId = id;
  const l = currentLayer();
  const slots = l.viewState
    ? l.viewState.fields.map((f) => new Map(clone(f)))
    : FieldProject.toSlots(l.document);
  slots.forEach((f, i) => (fields[i] = f));
  installGeometry(l.document);
  productionMode = l.document.mode;
  state.field = 0;
  app.lastReport = null;
  state.selected = null;
  r3.focus = [];
  selection.keys.clear();
  state.spotWindow = null;
  if ($("reviewTargetField")) $("reviewTargetField").value = "";
  v2.rect = null;
  state.bulk = new Set(l.viewState?.bulk || []);
  v2.plate = l.viewState?.plate ?? 384;
  $("plateSize").value = v2.plate;
  syncSourceWellSelection();
  r3.protected = new Set(l.viewState?.protected || []);
  r3.rules = clone(
    l.viewState?.rules || {
      allowed: "",
      empty: "",
      counts: "",
      match: "",
      sets: "",
    },
  );
  r3.baseline = clone(l.comparison || baseSnapshot());
  r3.reviewRevision = -1;
  r3.findings = [];
  r3.accepted = [];
  lastSnapshot = snapshot();
  refresh();
  updateFileUI();
}
function addDocument(doc, { example = false, role = FieldExperiment.roleFor(doc), viewState } = {}) {
  if (
    !example &&
    app.layers.length === 1 &&
    app.layers[0].example &&
    r3.history.length === 0
  ) {
    syncLayer();
    app.layers = [];
    app.activeId = null;
  }
  const l = {
    id: crypto.randomUUID(),
    name: doc.name,
    document: doc,
    example,
    role,
    viewState,
  };
  app.layers.push(l);
  app.experimentRevision++;
  activate(l.id);
  l.originalState = clone(snapshot());
  r3.baseline = clone(l.originalState);
  lastSnapshot = snapshot();
  updateFileUI();
}
function updateFileUI() {
  const l = currentLayer();
  if (!l) return;
  $("activeFilename").textContent = app.compareIds.size ? `Comparing ${app.compareIds.size} files` : l.name;
  $("fileMode").hidden = !!app.compareIds.size;
  $("fileMode").textContent =
    productionMode === "volume"
      ? "Volume (pL)"
      : "Drop counts";
  updateDispenseInputs();
  document
    .querySelector("#assignmentRows")
    .closest("table")
    .querySelector("th:last-child").textContent =
    productionMode === "volume" ? "Volume (pL)" : "Drops";
  document.querySelector('label[for="drops"]').textContent =
    productionMode === "volume" ? "Volume (pL)" : "Drops per source well";
  $("outFilename").value = portableFilename(l.name.replace(/\.fld$/i, "") + "_edited.fld");
  $("exportSelection").value = app.exportSelection;
}
document.querySelector("main").insertAdjacentHTML("beforebegin",
  `<div class="file-bar"><button id="activeFilename" aria-haspopup="dialog"></button>
  <div id="compareLegend" aria-label="Comparison file colors" hidden></div>
  <span id="fileMode" class="sub"></span><span id="loadStatus" role="status" class="sub"></span></div>`);
document.body.insertAdjacentHTML("beforeend", `
  <dialog id="fileManager" aria-labelledby="fileManagerTitle">
    <div class="row"><h2 id="fileManagerTitle">Loaded files</h2><span class="spacer"></span><button id="closeFiles" aria-label="Close loaded files">Close</button></div>
    <div class="row"><label class="import-button">Load .fld files <input id="importFld" type="file" accept=".fld" multiple></label>
    <button id="addBlankFile">New blank file</button><button id="downloadManagedFiles">Download all (ZIP)</button></div>
    <p id="fileManagerStatus" role="status"></p><p class="sub">Drag a handle to reorder files, or focus it and press ↑ or ↓.</p><div id="layerList"></div>
    <div class="row file-manager-actions"><button id="compareFiles">Compare selected files</button><button id="mergeFiles">Merge selected into active file</button></div>
  </dialog>`);
$("importFld").onchange = async (e) => {
  const documents = [], errors = [];
  for (const file of e.target.files) {
    try {
      documents.push(FldFormat.parse(await file.arrayBuffer(), file.name));
    } catch (err) {
      errors.push(file.name + ": " + err.message);
    }
  }
  e.target.value = "";
  acceptImportedFiles(documents, errors);
};
document.querySelector(".geometry").insertAdjacentHTML("afterend",
  '<input type="hidden" id="nativeGapX"><input type="hidden" id="nativeGapY">');
for (const id of ["rows", "cols"]) $(id).max = 500;
for (const id of ["pitchX", "pitchY", "startX", "startY", "gapX", "gapY"]) $(id).step = "any";
// Uniform gap controls explicitly replace their axis list, preserving the other axis.
for (const [id, axis, n] of [
  ["gapX", "X", "fieldCount"],
  ["gapY", "Y", "slideCount"],
])
  $(id).addEventListener("change", () => {
    $("nativeGap" + axis).value = Array(+$(n).value)
      .fill(+$(id).value)
      .join(" / ");
    record("Change " + axis + " field gaps");
  });
for (const [id, axis] of [
  ["fieldCount", "X"],
  ["slideCount", "Y"],
])
  $(id).addEventListener("change", () => {
    const input = $("nativeGap" + axis),
      list = input.value.split(/[\/,\s]+/).filter(Boolean);
    while (list.length < +$(id).value) list.push(list.at(-1) || "0");
    input.value = list.join(" / ");
    record("Change target dimensions");
  });
// Exact export representation; view visibility never adds or duplicates assignments.
function exportDocument() {
  const l = currentLayer();
  if (!l) throw Error("Open a .fld file.");
  const doc = FieldProject.fromSlots(l.document, fields, nativeGeometry());
  if (app.exportSelection === "selected") {
    const selected = new Set(selectedTargetFields());
    if (!selected.size)
      throw Error("Select target fields, or choose all fields for export.");
    doc.fields.forEach((f, i) => {
      const slot =
        Math.floor(i / doc.geometry.fieldsX) * 4 + (i % doc.geometry.fieldsX);
      if (!selected.has(slot)) f.spots = {};
    });
  }
  return doc;
}
const intendedBeforeProduction = intended;
intended = () => {
  const allowed =
    app.exportSelection === "selected" ? new Set(state.bulk) : null;
  return intendedBeforeProduction().filter(
    (p) => !allowed || allowed.has(p.fi),
  );
};
const summarizeBeforeProduction = summarize;
summarize = (rows, mode = productionMode) =>
  summarizeBeforeProduction(rows, mode);
// Check all active assignments, including spots retained outside the visible layout.
function checks() {
  const findings = [];
  const add = (severity, message, rows = []) =>
    findings.push({ id: findings.length, severity, message, rows });
  const visible = new Set(ids());
  const eligible = selectedTargetFields();
  if (app.exportSelection === "selected" && !eligible.length)
    add("blocked", "Select at least one target field, or choose all fields for export.");
  fields.forEach((field, fi) => {
    for (const [key, spot] of field) {
      const assignments = links(spot);
      const row = { fi, key, links: assignments, total: dropsAt(spot) };
      const location = visible.has(fi) ? `F${nativeNumber(fi)}:${key}` : `Slide ${Math.floor(fi / 4) + 1}, position ${fi % 4 + 1}:${key}`;
      if (!visible.has(fi) || !inGrid(key))
        add("blocked", `${location} lies outside the current geometry. Export will need to expand the layout to include it.`, [row]);
      for (const { well, value } of assignments) {
        if (!wellOnPlate(well))
          add("blocked", `${location} uses ${well}, outside the selected source plate.`, [row]);
        if (!Number.isFinite(+value) || +value <= 0 || productionMode === "drops" && !Number.isInteger(+value))
          add("blocked", `${location} has an invalid ${productionMode === "drops" ? "drop count" : "stored volume"}.`, [row]);
      }
      if (FldFormat.hasUnverifiedMultipleLinks(productionMode, assignments))
        add("blocked", `${location} uses multi-source .fld encoding that has not been verified in cellenONE.`, [row]);
    }
  });
  try {
    const layer = currentLayer(), geometry = nativeGeometry();
    for (const issue of FldFormat.geometryIssues(geometry)) add("blocked", issue);
    const doc = FieldProject.fromSlots(layer.document, fields, geometry);
    for (const issue of [...FieldExperiment.modeIssues(doc, layer.role), ...FieldExperiment.volumeIssues(doc)]) {
      const fi = issue.field ? nativeSlot(issue.field) : null;
      const rows = (issue.keys || []).map((key) => ({
        fi, key, links: links(fields[fi].get(key)), total: dropsAt(fields[fi].get(key)),
      }));
      add("warning", issue.message, rows);
    }
  } catch (err) { add("blocked", err.message); }
  if (!findings.length) add("passed", productionMode === "volume"
    ? "Geometry and source wells passed checks. Dispense volumes match within each target field."
    : "Geometry, source wells, and drop entries passed checks.");
  return findings;
}
const reviewBeforeProduction = renderReview;
renderReview = () => {
  reviewBeforeProduction();
  $("exportSelection").value = app.exportSelection;
};
// Export and provenance controls are in Review only.
const saveSection =
  $("saveProject").closest("details") ||
  $("saveProject").closest(".review-panel");
saveSection.insertAdjacentHTML(
  "beforeend",
  `<div class="export-controls"><label>Include <select id="exportSelection"><option value="all">Active file · all target fields</option><option value="selected">Selected target fields · other positions empty</option></select></label><label>Filename <input id="outFilename" value="edited.fld"></label><button id="instrumentExport" class="primary" disabled>Download field + review (ZIP)</button><p id="exportResult" role="status"></p></div><p id="reviewDownloadStatus" role="status"></p>`,
);
saveSection.querySelectorAll("button:disabled").forEach((b) => {
  if (b.id !== "instrumentExport") b.remove();
});
$("exportSelection").onchange = (e) => {
  app.exportSelection = e.target.value;
  r3.revision++;
  r3.reviewRevision = -1;
  record("Change export inclusion");
  renderReview();
};
async function sha256(bytes) {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
    .map((n) => n.toString(16).padStart(2, "0"))
    .join("");
}
const downloadUrls = new WeakMap();
function downloadFile(name, blob, status, message = "Ready to download.") {
  const oldUrl = status && downloadUrls.get(status);
  const url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url;
  a.download = portableFilename(name);
  a.textContent = a.download;
  if (status) {
    downloadUrls.set(status, url);
    status.replaceChildren(message + " ", a);
  } else {
    a.hidden = true;
    document.body.append(a);
  }
  a.click();
  if (!status) a.remove();
  if (oldUrl || !status) setTimeout(() => URL.revokeObjectURL(oldUrl || url), 60000);
}
// Export is always available. Fresh warnings are recorded, not used as a gate.
function exportCandidate({ allFields = false } = {}) {
  const layer = currentLayer(),
    notices = [];
  let geometry;
  try {
    geometry = nativeGeometry();
  } catch (e) {
    geometry = clone(layer.document.geometry);
    notices.push(
      "Invalid geometry inputs: " +
        e.message +
        " The last valid file geometry is used for this export.",
    );
  }
  const selected =
    !allFields && app.exportSelection === "selected" ? new Set(selectedTargetFields()) : null;
  if (selected && !selected.size)
    throw Error("Select at least one target field, or choose all fields for export.");
  const retained = fields.map((f, i) =>
    selected && !selected.has(i) ? new Map() : f,
  );
  return buildExportCandidate(layer, geometry, retained, notices);
}
function buildExportCandidate(layer, geometry, retained, notices = []) {
  let maxRow = geometry.rows,
    maxCol = geometry.cols,
    fx = geometry.fieldsX,
    fy = geometry.fieldsY;
  retained.forEach((f, i) => {
    if (!f.size) return;
    fx = Math.max(fx, (i % 4) + 1);
    fy = Math.max(fy, Math.floor(i / 4) + 1);
    for (const key of f.keys()) {
      const [r, c] = keyParts(key);
      maxRow = Math.max(maxRow, r);
      maxCol = Math.max(maxCol, c);
    }
  });
  // When retaining out-of-bounds assignments, preserve original native extents
  // where possible rather than shrinking unused margins and shifting later fields.
  if (maxRow > geometry.rows || maxCol > geometry.cols || fx > geometry.fieldsX || fy > geometry.fieldsY) {
    const original = FldFormat.parse(layer.document.source.raw).geometry;
    if (maxRow > geometry.rows) maxRow = Math.max(maxRow, original.rows);
    if (maxCol > geometry.cols) maxCol = Math.max(maxCol, original.cols);
    if (fx > geometry.fieldsX) fx = Math.max(fx, original.fieldsX);
    if (fy > geometry.fieldsY) fy = Math.max(fy, original.fieldsY);
  }
  const expanded =
    fx !== geometry.fieldsX ||
    fy !== geometry.fieldsY ||
    maxRow !== geometry.rows ||
    maxCol !== geometry.cols;
  geometry.fieldsX = fx;
  geometry.fieldsY = fy;
  geometry.rows = maxRow;
  geometry.cols = maxCol;
  for (const [k, n] of [
    ["gapsX", fx],
    ["gapsY", fy],
  ])
    while (geometry[k].length < n) geometry[k].push(geometry[k].at(-1) || 0);
  return {
    doc: FieldProject.fromSlots(layer.document, retained, geometry),
    expanded,
    notices,
  };
}
function rowsFromDocument(doc) {
  return doc.fields.flatMap((f, i) =>
    Object.entries(f.spots).map(([key, a]) => ({
      fi: Math.floor(i / doc.geometry.fieldsX) * 4 + (i % doc.geometry.fieldsX),
      key,
      links: a,
      total: a.reduce((n, l) => n + Number(l.value), 0),
    })),
  );
}
document.body.insertAdjacentHTML(
  "beforeend",
  '<dialog id="exportWarnings"><h2>Export with warnings</h2><p>The ZIP includes the field file and its review record. Review these warnings before using the field file in cellenONE.</p><ul id="exportWarningList"></ul><p id="exportGeometryWarning"></p><div class="row"><button id="cancelWarningExport">Cancel</button><button id="confirmWarningExport" class="primary">Download ZIP with warnings</button></div></dialog>',
);
let exportRequest = null, exportInProgress = false;
async function completeExport(request) {
  if (!request || exportInProgress) return;
  exportInProgress = true;
  $("instrumentExport").disabled = $("confirmWarningExport").disabled = true;
  try {
    if (request.revision !== r3.revision)
      throw Error(
        "The layout changed during the export preview. Click Export again.",
      );
    const { doc, expanded } = request.candidate;
    const layer = currentLayer();
    const filename = request.filename;
    const verified = FldFormat.verify(doc, { allowWarnings: true });
    const [digest, sourceDigest] = await Promise.all([
      sha256(verified.bytes),
      sha256(FldFormat.bytes(layer.document.source.raw)),
    ]);
    if (request.revision !== r3.revision || exportRequest !== request || layer !== currentLayer())
      throw Error("The layout or active file changed during export. Click Export again.");
    const rows = rowsFromDocument(doc);
    app.lastReport = {
      format: "cellenone-review-v1",
      exportFile: filename,
      exportSHA256: digest,
      source: {
        name: layer.name,
        sha256: sourceDigest,
      },
      mode: doc.mode,
      geometry: doc.geometry,
      geometryExpandedToRetainAssignments: expanded,
      summary: summarize(rows),
      byField: doc.fields.map((f, i) => ({
        field: i + 1,
        ...summarize(
          rows.filter(
            (p) =>
              p.fi ===
              Math.floor(i / doc.geometry.fieldsX) * 4 +
                (i % doc.geometry.fieldsX),
          ),
        ),
      })),
      bySlide: Array.from({ length: doc.geometry.fieldsY }, (_, i) => ({
        slide: i + 1,
        ...summarize(rows.filter((p) => Math.floor(p.fi / 4) === i)),
      })),
      dispensingAssignments: doc.fields.map((f, i) => ({
        field: i + 1,
        positions: f.spots,
      })),
      warnings: request.warnings,
      readBackError: null,
      exportedDespiteWarnings: request.warnings.length > 0,
      changes: diffs(),
      actions: clone(r3.actions),
      instrumentImportCheck: "Not performed by this browser application",
    };
    const stem = filename.slice(0, -4);
    const zip = fieldFilesZip([
      { name: filename, data: verified.bytes },
      { name: stem + "_review.json", data: new TextEncoder().encode(JSON.stringify(app.lastReport, null, 2)) },
    ]);
    $("exportWarnings").close();
    const warnings = request.warnings.length;
    downloadFile(stem + ".zip", zip, $("exportResult"),
      `Field and review record ready${warnings ? ` with ${warnings} warning${warnings === 1 ? "" : "s"}` : ""}. SHA-256 ${digest}.`);
  } catch (e) {
    const message = "Export stopped. " + e.message;
    $("exportResult").textContent = message;
    if ($("exportWarnings").open) $("exportWarnings").close();
    toast(message);
  } finally {
    exportInProgress = false;
    $("instrumentExport").disabled = $("confirmWarningExport").disabled = false;
  }
}
$("instrumentExport").onclick = () => {
  if (exportInProgress) return;
  try {
    const filename = fieldFilename($("outFilename").value || "edited.fld"),
      candidate = exportCandidate(),
      warnings = [
        ...candidate.notices,
        ...checks()
          .filter((f) => f.severity !== "passed")
          .map((f) => f.message),
      ];
    if (candidate.expanded)
      warnings.unshift(
        "Export geometry will expand to retain occupied positions outside the current grid. This can change field spacing; inspect the target in cellenONE. The editor geometry remains unchanged.",
      );
    exportRequest = { candidate, warnings, filename, revision: r3.revision };
    if (warnings.length) {
      $("exportWarningList").replaceChildren(
        ...warnings.slice(0, 20).map((text) => {
          const li = document.createElement("li");
          li.textContent = text;
          return li;
        }),
      );
      if (warnings.length > 20) {
        const li = document.createElement("li");
        li.textContent =
          warnings.length -
          20 +
          " further warnings are included in the review record.";
        $("exportWarningList").append(li);
      }
      $("exportGeometryWarning").textContent = candidate.expanded
        ? "Geometry expanded to retain occupied spots; verify physical spacing in cellenONE. Export dimensions: " +
          candidate.doc.geometry.fieldsX +
          " fields/slide × " +
          candidate.doc.geometry.fieldsY +
          " slides; " +
          candidate.doc.geometry.rows +
          " × " +
          candidate.doc.geometry.cols +
          " positions."
        : warnings.some((message) => /multi-source/i.test(message))
          ? "Multi-source encoding remains unverified in cellenONE."
          : "";
      $("exportWarnings").showModal();
    } else completeExport(exportRequest);
  } catch (e) {
    $("exportResult").textContent = e.message;
    toast(e.message);
  }
};
$("confirmWarningExport").onclick = () => completeExport(exportRequest);
$("cancelWarningExport").onclick = () => {
  $("exportWarnings").close();
  exportRequest = null;
};
$("saveReview").onclick = () =>
  downloadJSON(
    "review-current-layout.json",
    app.lastReport && r3.reviewRevision === r3.revision
      ? app.lastReport
      : {
          format: "cellenone-review-v1",
          exportSHA256: null,
          summary: summarize(intended()),
          findings: checks(),
          actions: r3.actions,
          reviewOutOfDate: r3.reviewRevision !== r3.revision,
        },
    $("reviewDownloadStatus"),
  );
// Provenance stays at project level, not duplicated into every undo snapshot.
const metadataBeforeProduction = projectMetadata;
projectMetadata = () => {
  syncLayer();
  return {
    ...metadataBeforeProduction(),
    production: {
      layers: app.layers,
      activeId: app.activeId,
      exportSelection: app.exportSelection,
      experiment: app.experiment,
      referenceId: app.referenceId,
    },
  };
};
const metadataRestoreBeforeProduction = restoreMetadata;
restoreMetadata = (m) => {
  if (m?.production) {
    if (app.compareIds.size) setComparison();
    app.experimentRevision++;
    app.layers = m.production.layers;
    app.activeId = m.production.activeId;
    for (const layer of app.layers) layer.role ||= FieldExperiment.roleFor(layer.document);
    app.experiment = m.production.experiment || null;
    app.referenceId = m.production.referenceId;
    app.initializing = false;
    $("startupDialog")?.close();
    app.exportSelection = m.production.exportSelection || "all";
    productionMode = currentLayer().document.mode;
  }
  metadataRestoreBeforeProduction(m);
  updateFileUI();
};
const recordBeforeProduction = record;
record = (name) => {
  const revision = r3.revision;
  recordBeforeProduction(name);
  if (revision !== r3.revision) {
    app.experimentRevision++;
    if (state.tab === "review" && $("reviewScope")?.value === "experiment") renderExperimentReview();
    app.lastReport = null;
  }
};
// Saved projects retain source bytes, canonical edited data, review and history.
function saveEditableProject(status) {
  const metadata = projectMetadata();
  downloadJSON("cellenONE-project.json", {
    format: "cellenone-project-v1",
    state: snapshot(),
    baseline: r3.baseline,
    actions: r3.actions,
    history: r3.history.slice(-100),
    redo: r3.redo,
    usability: metadata,
    accepted: r3.accepted,
    findings: r3.findings,
    reviewRevision: r3.reviewRevision,
    revision: r3.revision,
  }, status);
}
$("saveProject").onclick = () => {
  const status = $("reviewDownloadStatus");
  try { saveEditableProject(status); }
  catch (err) { status.textContent = "Could not save session. " + err.message; }
};
async function openProjectFromInput(event, fromSessionMenu = false) {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  try {
    const p = JSON.parse(await file.text());
    if (p?.format !== "cellenone-project-v1") throw Error("Not a production editor project.");
    FieldProject.prepareSavedSession(p);
    if (fromSessionMenu && !confirmSessionReplacement()) return;
    resetPageHistory();
    compareChoices.clear();
    mergeChoices.clear();
    experimentResult = null;
    app.metadataEdited = false;
    app.lastReport = null;
      restoreMetadata(p.usability);
    restore(p.state);
    lastSnapshot = snapshot();
    r3.baseline = p.baseline || baseSnapshot();
    r3.history = p.history?.slice(-100) || [];
    r3.redo = p.redo || [];
    r3.actions = p.actions || [];
    r3.revision++;
    r3.reviewRevision = -1;
    r3.findings = [];
    r3.accepted = [];
    u4.awaitingRecovery = false;
    $("restoreLocal").hidden = true;
    if (fromSessionMenu) setTab("target", { record: false });
    refresh();
    updateFileUI();
    restoreView();
    scheduleRecovery();
    toast("Project restored. Run export checks again.");
  } catch (err) {
    const message = "Could not open project: " + err.message;
    if (fromSessionMenu) $("startupStatus").textContent = message;
    else toast(message);
  }
}
$("openProject").onchange = (event) => openProjectFromInput(event);
// Selection changes invalidate only an export explicitly restricted to selected fields.
const selectTargetBeforeProduction = selectTargetField;
selectTargetField = (i, shift) => {
  selectTargetBeforeProduction(i, shift);
  lastSnapshot.bulk = [...state.bulk];
  scheduleRecovery();
  if (app.exportSelection === "selected") {
    r3.revision++;
    r3.reviewRevision = -1;
    app.lastReport = null;
    updateStatus();
  }
};
// Derive the blank document from the bundled default geometry.
const exampleBytes = Uint8Array.from(
  atob(JSON.parse($("example-bytes").textContent)),
  (c) => c.charCodeAt(0),
);
const defaultField = FldFormat.parse(exampleBytes, "Default.fld");
function blankDocument() {
  const blank = clone(defaultField);
  blank.fields.forEach((field) => { field.spots = {}; });
  return FldFormat.parse(FldFormat.serialize(blank), "Untitled.fld");
}
app.initializing = true;
addDocument(blankDocument(), { example: true });
$("useOriginal").onclick = () => {
  r3.baseline = clone(currentLayer().originalState);
  $("baselineLabel").textContent = "Compared with loaded source file";
  scheduleRecovery();
  renderReview();
};
document.querySelector(".geometry .geo-group:last-child").remove();
$("geometrySummary").remove();
document.querySelector("footer span:last-child").remove();
refresh();
updateFileUI();
lastSnapshot = snapshot();

const statusBeforeProduction = updateStatus;
updateStatus = () => {
  statusBeforeProduction();
  if (!currentLayer()) return;
  try {
    $("editStatus").textContent =
      FldFormat.dataSignature(
        FieldProject.fromSlots(
          currentLayer().document,
          fields,
          nativeGeometry(),
        ),
      ) === currentLayer().document.source.signature
        ? "No file changes"
        : "Edits pending";
  } catch {
    $("editStatus").textContent = "Geometry needs review";
  }
};
updateStatus();

// Durable recovery and competing-tab protection. Do not save until any previous
// session has been explicitly recovered or replaced by the user.
let recoveryToken = null,
  recoveryReady = false;
const recoveryChannel =
  typeof BroadcastChannel !== "undefined"
    ? new BroadcastChannel("cellenone-recovery")
    : null;
if (recoveryChannel)
  recoveryChannel.onmessage = (e) => {
    if (e.data !== recoveryToken)
      $("recoveryStatus").textContent =
        "Another tab saved; this copy will not overwrite it";
  };
let recoveryWrites = Promise.resolve();
function saveRecovery(clear = false) {
  const write = async () => {
  if (!recoveryReady || (!clear && (u4.awaitingRecovery || app.initializing))) return;
  try {
    const payload = clear ? null : {
      state: snapshot(),
      baseline: r3.baseline,
      actions: r3.actions,
      history: r3.history.slice(-100),
      redo: r3.redo,
      usability: projectMetadata(),
      savedAt: new Date().toISOString(),
    };
    const result = await ProjectRecovery.write(recoveryToken, payload);
    if (result.conflict) {
      $("recoveryStatus").textContent =
        "Another tab saved; save this copy as a project";
      return;
    }
    recoveryToken = result.token;
    recoveryChannel?.postMessage(recoveryToken);
    $("recoveryStatus").textContent = "Saved locally";
  } catch (e) {
    $("recoveryStatus").textContent =
      "Recovery storage unavailable; save project";
  }
  };
  recoveryWrites = recoveryWrites.then(write);
  return recoveryWrites;
}
const startupRecovery = (async () => {
  try {
    const saved = await ProjectRecovery.read();
    recoveryToken = saved?.token || null;
    recoveryReady = true;
    if (saved?.payload) {
      const s = FieldProject.prepareSavedSession(saved.payload);
      u4.awaitingRecovery = true;
      return () => {
        restoreMetadata(s.usability);
        restore(s.state);
        lastSnapshot = snapshot();
        r3.baseline = s.baseline || baseSnapshot();
        r3.actions = s.actions || [];
        r3.history = s.history || [];
        r3.redo = s.redo || [];
        r3.reviewRevision = -1;
        r3.findings = [];
        r3.accepted = [];
        u4.awaitingRecovery = false;
        $("restoreLocal").hidden = true;
        refresh();
        updateFileUI();
        restoreView();
        $("recoveryStatus").textContent =
          "Recovered saved project; rerun export checks";
      };
    }
  } catch (e) {
    $("recoveryStatus").textContent =
      recoveryReady ? "Previous session could not be restored" : "Recovery storage unavailable; save project";
  }
})();

// Display native sequential field numbers even for targets with fewer than four
// fields per slide; the view's fixed slide slots never leak into file identities.
function nativeNumber(slot) {
  return Math.floor(slot / 4) * geo().fieldCount + (slot % 4) + 1;
}
function nativeSlot(number) {
  return (
    Math.floor((number - 1) / geo().fieldCount) * 4 +
    ((number - 1) % geo().fieldCount)
  );
}
const fieldIdentityRender = renderField;
renderField = () => {
  fieldIdentityRender();
  $("fieldTitle").textContent = "Field " + nativeNumber(state.field);
  for (const o of $("fieldSelect").options)
    o.textContent = "Field " + nativeNumber(+o.value);
};
const targetIdentityRender = renderTarget;
renderTarget = () => {
  targetIdentityRender();
  for (const b of document.querySelectorAll(".field-tile")) {
    const slot = +b.dataset.field;
    b.setAttribute(
      "aria-label",
      "Slide " + (Math.floor(slot / 4) + 1) + ", Field " + nativeNumber(slot),
    );
    b.querySelector(".tile-head span").textContent =
      "Field " + nativeNumber(slot) + (state.bulk.has(slot) ? " ✓" : "");
  }
  $("targetSelection").textContent =
    "Slide " +
    (Math.floor(state.field / 4) + 1) +
    " · Field " +
    nativeNumber(state.field);
};
const menuIdentityShow = showMenu;
showMenu = (e, items) =>
  menuIdentityShow(
    e,
    items.map(([label, fn, disabled]) => [
      label.replace(/Field (\d+)/g, (_, n) => "Field " + nativeNumber(+n - 1)),
      fn,
      disabled,
    ]),
  );
const reviewIdentityRender = renderReview;
renderReview = () => {
  reviewIdentityRender();
  for (const b of document.querySelectorAll(
    "[data-region],[data-inspect-field],[data-diff]",
  ))
    b.textContent = b.textContent
      .replace(/Field (\d+)/g, (_, n) => "Field " + nativeNumber(+n - 1))
      .replace(/^F(\d+)([: ·])/, (_, n, c) => "F" + nativeNumber(+n - 1) + c);
  for (const id of ["compareA", "compareB"])
    for (const o of $(id).options)
      o.textContent = "Field " + nativeNumber(+o.value);
};
const gapsDiffs = diffs;
diffs = () => {
  const d = gapsDiffs(),
    before = r3.baseline.nativeGaps;
  if (before && !same(before, [$("nativeGapX").value, $("nativeGapY").value]))
    d.push({
      fi: null,
      key: "native gaps",
      type: "Native spacing",
      before: before.join(" | "),
      after: $("nativeGapX").value + " | " + $("nativeGapY").value,
    });
  return d;
};
const findNative = $("findGo").onclick;
$("findGo").onclick = () => {
  const original = $("findValue").value;
  $("findValue").value = original.replace(
    /^F(\d+):/i,
    (_, n) => "F" + (nativeSlot(+n) + 1) + ":",
  );
  findNative();
  $("findValue").value = original;
};
refresh();
updateFileUI();

// Every finding has an inspectable target, including successful read-back results.
const findingsWithInspection = renderFindings;
renderFindings = () => {
  findingsWithInspection();
  const stale = r3.reviewRevision !== r3.revision;
  const blocked = r3.findings.some((finding) => finding.severity === "blocked");
  const unaccepted = r3.findings.some((finding) => finding.severity === "warning" &&
    !r3.accepted.some((accepted) => accepted.id === finding.id && accepted.revision === r3.revision));
  $("reviewState").textContent = stale ? "Needs review · out of date"
    : blocked ? "Export warnings" : unaccepted ? "Needs review" : "Export checks passed";
  $("instrumentExport").disabled = exportInProgress;
  document.querySelectorAll("#findings .finding").forEach((div, i) => {
    const f = r3.findings[i],
      b = div.querySelector("button");
    if (!b) return;
    b.onclick = () => {
      let rows = f.rows || [];
      if (!rows.length) {
        try {
          rows = rowsFromDocument(exportCandidate().doc);
        } catch {
          rows = intended();
        }
      }
      showRows(
        rows,
        (stale ? "Current layout — previous check is out of date. " : "") +
          f.message,
      );
      if (!rows.length)
        $("reviewInspectorTitle").textContent =
          f.message + " · no assigned positions";
    };
  });
};
refresh();
