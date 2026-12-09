function updateDispenseInputs() {
  const input = $("drops"), drops = productionMode === "drops";
  input.step = drops ? "1" : "any";
  input.min = drops ? "1" : "0";
  if (drops) input.max = String(maxDropsPerWell);
  else input.removeAttribute("max");
  input.required = true;
  if (input.dataset.mode !== productionMode) input.value = "1";
  input.dataset.mode = productionMode;
  if ($("dispenseMode")) $("dispenseMode").value = productionMode;
}

function workingDocument() {
  return FieldProject.fromSlots(currentLayer().document, fields, nativeGeometry());
}
function experimentLayers() {
  return app.layers.map((layer) => ({
    id: layer.id, role: layer.role, name: layer.name,
    doc: layer.id === app.activeId ? workingDocument() : layer.document,
  }));
}
function resolveReference(layers) {
  const candidates = layers.filter((layer) => layer.role === "dmso");
  if (layers.some((l) => l.id === app.referenceId && l.role !== "moat")) return app.referenceId;
  return candidates.length === 1 ? candidates[0].id : null;
}

function confirmSessionReplacement() {
  const hasEdits = !app.initializing && (app.metadataEdited || r3.history.length || app.layers.some((layer) => {
    try {
      const doc = layer === currentLayer() ? workingDocument() : layer.document;
      return FldFormat.dataSignature(doc) !== doc.source.signature;
    } catch { return true; }
  }));
  return !hasEdits || confirm("Replace this session and discard its unsaved edits?");
}

function replaceSession(entries, template = null, { force = false } = {}) {
  if (!force && !confirmSessionReplacement()) return false;
  if (app.compareIds.size) setComparison();
  resetPageHistory();
  compareChoices.clear();
  mergeChoices.clear();
  app.initializing = false;
  experimentResult = null;
  app.metadataEdited = false;
  app.layers = [];
  app.activeId = null;
  app.experiment = null;
  app.referenceId = null;
  app.exportSelection = "all";
  app.lastReport = null;
  r3.history = [];
  r3.redo = [];
  r3.actions = [];
  r3.clipboard = null;
  v2.clip = null;
  r3.focus = [];
  r3.wellSelection.clear();
  r3.move = null;
  r3.revision++;
  $("reviewScope").value = "file";
  for (const entry of entries) addDocument(entry.doc, entry);
  if (template) {
    app.referenceId = app.layers[template.reference]?.id;
    app.experiment = { name: template.name };
    activate(app.referenceId || app.layers[0].id);
    $("reviewScope").value = "experiment";
    runExperimentChecks();
  }
  u4.awaitingRecovery = false;
  $("startupDialog").close();
  $("restoreLocal").hidden = true;
  scheduleRecovery();
  return true;
}

function acceptImportedFiles(documents, errors) {
  const initial = app.initializing || $("startupDialog").open;
  if (documents.length) {
    if (initial) {
      if (replaceSession(documents.map((doc) => ({ doc })))) setTab("target");
    } else {
      if (app.compareIds.size) setComparison();
      for (const doc of documents) addDocument(doc);
    }
    if ($("fileManager").open) renderFileManager();
    if (!app.initializing) scheduleRecovery();
  }
  $("loadStatus").textContent = [...errors, ...(documents.length
    ? [`Read ${documents.length} .fld file${documents.length === 1 ? "" : "s"}`]
    : [])].join(" · ");
  $("fileManagerStatus").textContent = $("loadStatus").textContent;
  $("startupStatus").textContent = errors.join(" · ");
  renderExperimentWarning();
}

const templateFormat = "cellenone-experiment-template-v1";
let builtinTemplate = JSON.parse($("template-data").textContent);
let localTemplates = [];
let selectedTemplate = null;
let loadingTemplates = true;
let builtinTemplateDeleted = false;
let deletingTemplate = false;
const templateFilenameOrder = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
function sortTemplateFiles(files) {
  return [...files].sort((first, second) => {
    const a = first.name.match(/\d+/)?.[0], b = second.name.match(/\d+/)?.[0];
    if (a === undefined && b !== undefined) return 1;
    if (a !== undefined && b === undefined) return -1;
    return (a !== undefined && b !== undefined ? templateFilenameOrder.compare(a, b) : 0) ||
      templateFilenameOrder.compare(first.name, second.name);
  });
}
function orderTemplate(template) {
  const referenceFile = template.files[template.reference];
  const files = sortTemplateFiles(template.files);
  return { ...template, files, reference: referenceFile ? files.indexOf(referenceFile) : null };
}
function unpackTemplate(template) {
  if (template.format !== templateFormat || typeof template.name !== "string" ||
    !template.name.trim() || !Array.isArray(template.files) || !template.files.length ||
    !(template.reference === null || Number.isInteger(template.reference) &&
      template.reference >= 0 && template.reference < template.files.length))
    throw Error("Invalid experiment template.");
  return template.files.map(({ name, role, bytes, text }, index) => {
    if (typeof name !== "string" || !/\.fld$/i.test(name) ||
      !Object.hasOwn(FieldExperiment.roles, role) ||
      (index === template.reference && role === "moat") ||
      (typeof text !== "string" && typeof bytes !== "string"))
      throw Error("A template file is invalid.");
    return { doc: FldFormat.parse(typeof text === "string" ? text : atob(bytes), name), role };
  });
}
function snapshotTemplateFiles() {
  // A layout reduced in Target can retain occupied positions outside its view.
  // A template must never silently omit those positions.
  for (const layer of app.layers) {
    const snapshot = layer === currentLayer() ? baseSnapshot() : layer.viewState;
    if (!snapshot) continue;
    const g = snapshot.geometry;
    const hidden = snapshot.fields.some((spots, slot) => spots.length && (
      slot % 4 >= g.fieldCount || Math.floor(slot / 4) >= g.slideCount ||
      spots.some(([key]) => { const [row, col] = keyParts(key); return row > g.rows || col > g.cols; })
    ));
    if (hidden) throw Error(`Restore the geometry of ${layer.name} to include all occupied spots before saving a template.`);
  }
  const layers = experimentLayers(), id = resolveReference(layers);
  const files = layers.map(({ doc, role, name }) => ({
    name, role, text: FldFormat.verify(doc, { allowWarnings: true }).text,
  }));
  return { files, referenceFile: files[layers.findIndex((layer) => layer.id === id)] };
}
async function storeTemplate(template) {
  template = orderTemplate(template);
  await ProjectRecovery.saveTemplate(template);
  localTemplates.push(template);
  selectedTemplate = template;
  $("templateDownloadStatus").textContent = "";
  renderTemplates();
}
function templateButton(label, action) {
  const button = document.createElement("button");
  button.textContent = label;
  button.onclick = action;
  return button;
}
function renderTemplates() {
  const templates = loadingTemplates || builtinTemplateDeleted ? localTemplates : [builtinTemplate, ...localTemplates];
  if (!templates.includes(selectedTemplate)) selectedTemplate = templates[0] ?? null;
  $("templateFolders").replaceChildren(...templates.map((template) => {
    const button = templateButton(template.name, () => {
      if (selectedTemplate !== template) {
        $("templateStatus").textContent = "";
        $("templateDownloadStatus").textContent = "";
      }
      selectedTemplate = template;
      renderTemplates();
    });
    button.setAttribute("aria-pressed", String(template === selectedTemplate));
    return button;
  }));
  $("saveTemplate").disabled = app.initializing;
  $("templateLibrary").hidden = !selectedTemplate;
  $("emptyTemplates").hidden = !!selectedTemplate;
  if (!selectedTemplate) {
    $("emptyTemplates").textContent = loadingTemplates ? "Loading templates…" : "No saved templates.";
    return;
  }
  $("templateName").textContent = selectedTemplate.name;
  $("templateOrigin").textContent = selectedTemplate === builtinTemplate ? "Built-in template" : "Saved on this browser";
  $("templateFiles").replaceChildren(...selectedTemplate.files.map(({ name, role, bytes, text }) => {
    const row = document.createElement("li");
    const raw = text ?? atob(bytes);
    const volume = /TrueField Data:/i.test(raw.slice(0, raw.search(/Field Data:/i) + 11));
    row.textContent = `${name} · ${FieldExperiment.roles[role]} · ${volume ? "Volume (pL)" : "Drops"}`;
    return row;
  }));
  $("deleteTemplate").disabled = deletingTemplate;
}

function renderExperimentWarning() {
  if (!$("experimentWarning")) return;
  let warnings = [];
  try {
    if (!app.initializing) {
      const layers = experimentLayers();
      const referenceId = resolveReference(layers);
      const baseline = layers.find((l) => l.id === referenceId) || layers.find((l) => l.role !== "moat");
      warnings = layers.flatMap(({ doc, role, name }) => {
        const geometry = baseline && role !== "moat" ? FieldExperiment.differences(baseline.doc, doc) : [];
        return [
          ...(geometry.length ? [`${name} differs from ${baseline.name}. ${geometry.join("; ")}.`] : []),
          ...(role === "cells" && doc.mode !== "drops" ? [`${name} is a cell dispense file in volume mode. Use drop counts.`] : []),
        ];
      });
    }
  } catch (e) { warnings = [e.message]; }
  $("experimentWarning").hidden = !warnings.length;
  $("experimentWarningText").textContent = warnings.join(" ");
}

function positionLabels(keys) {
  return keys.map((key) => {
    const option = document.createElement("option");
    option.value = option.textContent = key;
    return option;
  });
}
function showExperimentPositions(layerId, field, keys, { map, trigger } = {}) {
  if (!keys.length) return;
  rememberPage(trigger);
  if (app.compareIds.size) setComparison();
  if (layerId !== app.activeId) activate(layerId);
  const slot = nativeSlot(field);
  selectField(slot);
  setTab("field", { record: false });
  differenceInspection = map ? { layerId, slot, map, revision: app.experimentRevision } : null;
  setTool("select");
  r3.focus = [];
  selectSpot(keys[0], true);
  setSpotSelection(keys);
  requestAnimationFrame(() => {
    if (state.tab !== "field" || app.activeId !== layerId || state.field !== slot) return;
    selectSpot(keys[0], true);
    setSpotSelection(keys);
  });
}
function positionControl(step, field, keys) {
  const select = document.createElement("select");
  select.setAttribute("aria-label", `Position in field ${field}`);
  select.append(...positionLabels(keys));
  return [select, templateButton("Show positions", () =>
    showExperimentPositions(step.id, field, [select.value, ...keys.filter((k) => k !== select.value)]))];
}
function addFinding(parent, step, title, field, keys, warning = false) {
  const row = document.createElement("div");
  row.className = warning ? "experiment-finding warning" : "experiment-finding";
  const message = document.createElement("span");
  message.textContent = title;
  row.append(message);
  if (keys?.length) row.append(...positionControl(step, field, keys));
  parent.append(row);
}
let experimentResult = null, displayedExperimentResult = null;
const reviewSymbols = {
  occupied: { label: "Shared", symbol: "●", color: "#42556b" },
  additional: { label: "Additional", symbol: "■", color: "#007963" },
  lost: { label: "Lost", symbol: "×", color: "#ac320d" },
  blank: { label: "Cell blank (DMSO only)", symbol: "○", color: "#ab6100" },
};
function reviewLegendItem({ label, symbol, color }) {
  const item = document.createElement("span"), mark = document.createElement("b");
  mark.textContent = symbol;
  mark.style.color = color;
  mark.setAttribute("aria-hidden", "true");
  item.append(mark, " " + label);
  return item;
}
function drawReviewMark(ctx, kind, x, y, size) {
  ctx.fillStyle = ctx.strokeStyle = reviewSymbols[kind].color;
  const half = size / 2;
  if (kind === "additional") ctx.fillRect(x - half, y - half, size, size);
  else {
    ctx.beginPath();
    if (kind === "lost") {
      ctx.lineWidth = Math.max(.8, size * .24);
      ctx.moveTo(x - half, y - half); ctx.lineTo(x + half, y + half);
      ctx.moveTo(x + half, y - half); ctx.lineTo(x - half, y + half);
      ctx.stroke();
    } else if (kind === "blank") {
      ctx.lineWidth = Math.max(.8, size * .19);
      ctx.arc(x, y, half * .83, 0, 2 * Math.PI);
      ctx.stroke();
    } else {
      ctx.arc(x, y, half * .83, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
}
function drawReviewMap(map, geometry, width, label) {
  const chart = document.createElement("canvas");
  const height = Math.max(24, Math.round(width * geometry.rows / geometry.cols));
  const scale = Math.max(2, window.devicePixelRatio);
  chart.width = Math.round(width * scale);
  chart.height = Math.round(height * scale);
  chart.style.width = width + "px";
  chart.style.aspectRatio = width + " / " + height;
  chart.setAttribute("role", "img");
  chart.setAttribute("aria-label", label);
  const ctx = chart.getContext("2d");
  ctx.scale(scale, scale);
  const dx = width / geometry.cols, dy = height / geometry.rows;
  for (const [kind, keys] of Object.entries(map)) {
    for (const key of keys) {
      const [row, col] = keyParts(key);
      drawReviewMark(ctx, kind, (col - .5) * dx, (row - .5) * dy, Math.max(1, Math.min(dx, dy) * .88));
    }
  }
  return chart;
}
function differenceCounts(additional, lost) {
  return `${additional.toLocaleString()} additional · ${lost.toLocaleString()} lost`;
}
function cellSpotCounts(onDmso, additional, blanks) {
  return `${onDmso.toLocaleString()} cell spots on DMSO · ${blanks.toLocaleString()} blank spots · ${(onDmso + additional).toLocaleString()} total cell spots`;
}
function mapCounts(map, compared) {
  return compared ? differenceCounts(map.additional.length, map.lost.length)
    : `${map.occupied.length.toLocaleString()} occupied`;
}
function renderStepMaps(card, step) {
  const geometry = step.doc.geometry;
  const overview = document.createElement("div");
  overview.className = "review-map-overview";
  const fieldsBox = document.createElement("details"), fieldsTitle = document.createElement("summary");
  fieldsBox.className = "review-field-maps";
  fieldsBox.dataset.reviewSection = step.id + ":fields";
  fieldsTitle.textContent = "Target fields";
  fieldsBox.append(fieldsTitle);
  const showCellBlanks = step.compared && step.role === "cells";
  for (const [index, map] of step.maps.entries()) {
    const field = index + 1;
    const summaryText = `Field ${field} · ${mapCounts(map, step.compared)}` + (showCellBlanks
      ? " · " + cellSpotCounts(map.occupied.length, map.additional.length, map.lost.length) : "");
    const displayMap = showCellBlanks
      ? { occupied: map.occupied, additional: map.additional, blank: map.lost } : map;
    if (index % geometry.fieldsX === 0) {
      const slide = document.createElement("div");
      slide.className = "review-slide-maps";
      const label = document.createElement("strong");
      label.textContent = "Slide " + (Math.floor(index / geometry.fieldsX) + 1);
      slide.append(label);
      overview.append(slide);
    }
    const thumb = document.createElement("figure");
    const caption = document.createElement("figcaption");
    caption.textContent = String(field);
    thumb.append(drawReviewMap(displayMap, geometry, 148, summaryText), caption);
    overview.lastElementChild.append(thumb);
    const details = document.createElement("details"), summary = document.createElement("summary");
    summary.textContent = summaryText;
    details.dataset.reviewSection = step.id + ":" + field;
    details.append(summary);
    const controls = document.createElement("div");
    controls.className = "row";
    for (const [text, keys] of [["Select additional", map.additional], ["Select lost", map.lost]]) {
      if (!step.compared) continue;
      const button = templateButton(text, (event) => showExperimentPositions(step.id, field, keys, {
        map: displayMap, trigger: event.currentTarget,
      }));
      button.dataset.differenceSelection = "";
      button.dataset.hasPositions = String(keys.length > 0);
      button.disabled = !keys.length || experimentResult?.revision !== app.experimentRevision;
      controls.append(button);
    }
    details.append(controls);
    details.addEventListener("toggle", () => {
      if (details.open && !details.querySelector("canvas"))
        details.append(drawReviewMap(displayMap, geometry, Math.min(480, Math.max(240, geometry.cols * 5)), summaryText));
    });
    fieldsBox.append(details);
  }
  card.append(overview, fieldsBox);
}
function runExperimentChecks() {
  try {
    const layers = experimentLayers(), referenceId = resolveReference(layers);
    experimentResult = {
      referenceId, revision: app.experimentRevision, review: FieldExperiment.review(layers, referenceId),
    };
    renderExperimentReview();
  } catch (err) {
    $("experimentCheckStatus").textContent = err.message;
  }
}
function renderExperimentReview() {
  const select = $("experimentReference");
  const layers = app.layers.filter((layer) => layer.role !== "moat");
  select.replaceChildren(new Option("Select a DMSO file", ""), ...layers.map((l) => new Option(l.name, l.id)));
  const referenceId = resolveReference(app.layers);
  select.value = referenceId || "";
  const stale = experimentResult && experimentResult.revision !== app.experimentRevision;
  $("experimentCheckStatus").textContent = stale ? "Results out of date · run checks again."
    : !experimentResult ? "Run checks to compare positions." : !referenceId ? "Select a DMSO reference to compare positions."
    : "";
  const output = $("experimentResults");
  if (!experimentResult) {
    output.replaceChildren();
    displayedExperimentResult = null;
    syncDifferenceLegend();
    return;
  }
  if (stale) {
    output.querySelectorAll("[data-difference-selection]").forEach((button) => { button.disabled = true; });
  }
  if (experimentResult === displayedExperimentResult) return;
  displayedExperimentResult = experimentResult;
  const results = document.createDocumentFragment();
  const review = experimentResult.review;
  for (const step of review.steps) {
    const card = document.createElement("section");
    card.className = "panel experiment-step review-panel";
    const header = document.createElement("div");
    header.className = "row";
    const title = document.createElement("h3");
    title.textContent = step.name;
    const role = document.createElement("select");
    role.setAttribute("aria-label", "Role for " + step.name);
    role.append(...Object.entries(FieldExperiment.roles).map(([value, label]) => new Option(label, value)));
    role.value = step.role;
    role.onchange = () => {
      const layer = app.layers.find((l) => l.id === step.id);
      if (!layer) return;
      layer.role = role.value;
      layer.roleEdited = true;
      if (role.value === "moat" && app.referenceId === layer.id) app.referenceId = null;
      app.metadataEdited = true;
      app.experimentRevision++;
      r3.revision++;
      r3.reviewRevision = -1;
      app.lastReport = null;
      scheduleRecovery();
      renderExperimentWarning();
      renderExperimentReview();
    };
    header.append(title, role, templateButton("Review file", () => {
      if (!app.layers.some((l) => l.id === step.id)) return;
      openFileForEditing(step.id);
      $("reviewScope").value = "file";
      renderReview();
    }));
    card.append(header);
    if (step.geometry.length) addFinding(card, step,
      `Geometry differs from ${review.geometryReference.name}. ${step.geometry.join("; ")}. Differences were skipped.`, null, null, true);
    for (const issue of step.issues) addFinding(card, step, issue.message, issue.field, issue.keys, true);
    if (step.role === "moat" || step.role === "pickup")
      addFinding(card, step, `${FieldExperiment.roles[step.role]} position map · exempt from DMSO coverage.`);
    if (step.compared) {
      const totals = step.maps.reduce((sum, map) => ({
        occupied: sum.occupied + map.occupied.length,
        additional: sum.additional + map.additional.length,
        lost: sum.lost + map.lost.length,
      }), { occupied: 0, additional: 0, lost: 0 });
      if (step.role === "cells") addFinding(card, step, cellSpotCounts(totals.occupied, totals.additional, totals.lost));
      addFinding(card, step, differenceCounts(totals.additional, totals.lost));
    }
    renderStepMaps(card, step);
    results.append(card);
  }
  output.replaceChildren(results);
  syncDifferenceLegend();
}

$("reviewTab").insertAdjacentHTML("afterend", '<button id="templatesTab" class="tab" role="tab" aria-controls="templatesView" aria-selected="false">Templates</button>');
document.querySelector("main").insertAdjacentHTML("beforeend", `
<section id="templatesView" role="tabpanel" aria-labelledby="templatesTab" hidden>
  <div class="review-heading"><h2>Experiment templates</h2><div class="row">
    <button id="saveTemplate">Save as template</button>
    <label class="import-button">Import template <input id="importTemplate" type="file" accept=".fld,.json" multiple></label>
  </div></div>
  <p id="templateStatus" role="status"></p>
  <p id="emptyTemplates" hidden></p>
  <div id="templateLibrary" class="template-library">
    <nav id="templateFolders" aria-label="Experiment folders"></nav>
    <section class="review-panel">
      <h3 id="templateName"></h3><p id="templateOrigin" class="sub"></p>
      <ol id="templateFiles"></ol>
      <div class="row"><button id="openTemplate" class="primary">Open experiment</button>
      <button id="editTemplate">Edit template</button>
      <button id="exportTemplate">Download template (ZIP)</button>
      <button id="deleteTemplate">Delete template</button></div>
      <p id="templateDownloadStatus" role="status"></p>
    </section>
  </div>
</section>`);
document.body.insertAdjacentHTML("beforeend", `
<dialog id="startupDialog" aria-labelledby="startupTitle">
  <div class="startup-heading">
    <button id="returnToSession" aria-label="Esc, return to current session" aria-keyshortcuts="Escape" hidden>Esc</button>
    <h2 id="startupTitle">Start a Field Editor session</h2>
  </div>
  <div class="startup-choices">
    <button id="newBlank">New blank file</button>
    <button id="startupFiles">Open .fld files</button>
    <button id="openSavedSession">Open saved session</button>
    <input id="savedSessionFile" type="file" accept=".json,application/json" hidden>
    <button id="startupTemplates">Open experiment template</button>
    <button id="restoreLocal" hidden>Resume previous session</button>
  </div>
  <div id="sessionDownloads" class="row" hidden>
    <button id="saveSession">Save current session</button>
    <button id="exportSessionFields">Download all field files (ZIP)</button>
  </div>
  <p id="startupStatus" role="status"></p>
</dialog>
<dialog id="modeDialog" aria-labelledby="modeTitle">
  <form id="modeForm">
    <h2 id="modeTitle">Change dispensing mode</h2>
    <p id="modePreview"></p>
    <label id="modeVolumeLabel">Volume per dispense (pL)
      <input id="modeVolume" type="number" min="0" step="any">
    </label>
    <div class="row"><button id="cancelMode" type="button">Cancel</button><button class="primary" type="submit">Apply mode change</button></div>
  </form>
</dialog>
<dialog id="nameTemplateDialog" aria-labelledby="nameTemplateTitle">
  <form id="templateForm">
    <h2 id="nameTemplateTitle">Save as template</h2>
    <label>Experiment name <input id="newTemplateName" required maxlength="120"></label>
    <div class="import-template-options">
      <div id="importTemplateRoles" class="import-template-options"></div>
      <label>DMSO reference <select id="importTemplateReference"></select></label>
    </div>
    <p id="saveTemplateStatus" role="status"></p>
    <div class="row"><button id="cancelSaveTemplate" type="button">Cancel</button>
    <button id="confirmSaveTemplate" class="primary" type="submit">Save template</button></div>
  </form>
</dialog>`);
$("redo").insertAdjacentHTML("afterend", '<button id="openStartup">Session</button>');
document.querySelector(".file-bar").insertAdjacentHTML("afterend",
  '<div id="experimentWarning" class="experiment-warning" role="status" hidden><span id="experimentWarningText"></span> <button id="openExperimentWarnings">Review experiment</button></div>');
document.querySelector(".paint-panel").insertAdjacentHTML("afterbegin",
  '<div class="row dispense-settings"><label for="dispenseMode">Dispensing mode</label> <select id="dispenseMode"><option value="drops">Drop</option><option value="volume">Volume (pL)</option></select></div>');

const reviewView = $("reviewView"), fileReview = document.createElement("div");
fileReview.id = "activeFileReview";
fileReview.append(...reviewView.children);
reviewView.append(fileReview);
reviewView.insertAdjacentHTML("afterbegin", `
<div class="row review-scope"><label>Review scope <select id="reviewScope"><option value="file">Active file</option><option value="experiment">Whole experiment</option></select></label></div>
<section id="experimentReview" hidden>
  <div class="row review-scope">
    <label>DMSO reference <select id="experimentReference"></select></label>
    <button id="runExperimentChecks" class="primary">Run checks</button>
  </div>
  <p id="experimentCheckStatus" role="status"></p>
  <div id="experimentResults"></div>
</section>`);
fileReview.insertAdjacentHTML("afterbegin", `
<div class="row field-review-scope">
  <label>Inspect <select id="reviewTargetField"></select></label>
</div>
<section id="targetFieldReview" class="review-panel" aria-label="Target field findings" hidden></section>`);

function renderFieldReview() {
  const select = $("reviewTargetField"), target = $("targetFieldReview");
  const selected = select.value;
  select.replaceChildren(new Option("All target fields", ""), ...ids()
    .map((slot) => new Option("Field " + nativeNumber(slot), String(slot))));
  select.value = [...select.options].some((option) => option.value === selected) ? selected : "";
  target.hidden = !select.value;
  for (const element of fileReview.children)
    if (element !== target && !element.classList.contains("field-review-scope")) {
      if (!element.closest("[data-field-review-hidden]") && select.value && !element.hidden) {
        element.dataset.fieldReviewHidden = "";
        element.hidden = true;
      } else if (!select.value && element.hasAttribute("data-field-review-hidden")) {
        delete element.dataset.fieldReviewHidden;
        element.hidden = false;
      }
    }
  if (target.hidden) return;
  target.replaceChildren();
  const slot = Number(select.value), field = nativeNumber(slot);
  const rows = fields[slot];
  const title = document.createElement("h3");
  title.textContent = `Slide ${Math.floor(slot / 4) + 1} · Field ${field}`;
  const summary = document.createElement("p");
  const totals = summarize([...rows].filter(([key]) => inGrid(key)).map(([key, spot]) => ({
    fi: slot, key, links: links(spot), total: dropsAt(spot),
  })));
  const amount = totals.volumePL === null ? `${totals.drops.toLocaleString()} drops` : `${totals.volumePL.toLocaleString()} pL`;
  summary.textContent = `${totals.spots} occupied positions · ${totals.dispenses} dispense links · ${amount}`;
  const table = document.createElement("table");
  table.innerHTML = "<caption>Source well totals</caption><thead><tr><th>Source well</th><th>" +
    (productionMode === "volume" ? "Total volume (pL)" : "Total drops") + "</th></tr></thead>";
  for (const well of totals.wells) {
    const row = table.insertRow();
    row.insertCell().textContent = well.well;
    row.insertCell().textContent = formatReviewAmount(well.volumePL ?? well.drops);
  }
  target.append(title, summary, table, templateButton("Open target field", () => { selectField(slot); setTab("field"); }));
  // Field inspection uses the complete file even if export is limited to a subset.
  const inclusion = app.exportSelection;
  let findings;
  try {
    app.exportSelection = "all";
    findings = checks().filter((finding) => finding.severity !== "passed" &&
      (!finding.rows.length || finding.rows.some((row) => row.fi === slot)));
  } finally { app.exportSelection = inclusion; }
  if (!findings.length) addFinding(target, currentLayer(), "No findings for this field.");
  for (const finding of findings) addFinding(target, currentLayer(), finding.message, field,
    [...new Set(finding.rows.filter((p) => p.fi === slot).map((p) => p.key).filter(Boolean))], true);
}

const renderActiveFileReview = renderReview;
renderReview = () => {
  const whole = $("reviewScope").value === "experiment";
  fileReview.hidden = whole;
  $("experimentReview").hidden = !whole;
  syncDifferenceLegend();
  if (whole) renderExperimentReview();
  else {
    renderActiveFileReview();
    renderFieldReview();
  }
};
$("reviewScope").onchange = renderReview;
$("reviewTargetField").onchange = renderFieldReview;
$("runExperimentChecks").onclick = runExperimentChecks;
$("experimentReference").onchange = (e) => {
  app.referenceId = e.target.value || null;
  app.experimentRevision++;
  app.metadataEdited = true;
  scheduleRecovery();
  renderExperimentWarning();
  renderExperimentReview();
};
$("openExperimentWarnings").onclick = () => { $("reviewScope").value = "experiment"; setTab("review"); };
const setEditorTab = setTab;
setTab = (tab) => {
  if (tab !== "templates") {
    $("templatesView").hidden = true;
    $("templatesTab").classList.remove("active");
    $("templatesTab").setAttribute("aria-selected", "false");
    setEditorTab(tab);
    return;
  }
  captureView();
  state.tab = tab;
  for (const name of ["target", "field", "review", "templates"]) {
    $(name + "View").hidden = name !== tab;
    $(name + "Tab").classList.toggle("active", name === tab);
    $(name + "Tab").setAttribute("aria-selected", String(name === tab));
  }
  window.scrollTo(0, 0);
  renderTemplates();
};
$("templatesTab").onclick = () => setTab("templates");

$("openStartup").onclick = () => {
  $("returnToSession").hidden = app.initializing;
  $("sessionDownloads").hidden = app.initializing;
  $("startupStatus").textContent = "";
  $("startupDialog").showModal();
};
$("openSavedSession").onclick = () => $("savedSessionFile").click();
$("savedSessionFile").onchange = (event) => openProjectFromInput(event, true);
$("saveSession").onclick = () => {
  try {
    saveEditableProject($("startupStatus"));
  } catch (err) { $("startupStatus").textContent = err.message; }
};
function downloadSessionFields(status) {
  try {
    const warnings = [];
    const entries = app.layers.map((layer) => {
      try {
        const saved = layer.viewState?.fields.map((spots) => new Map(spots));
        const candidate = layer === currentLayer() ? exportCandidate({ allFields: true })
          : buildExportCandidate(layer, clone(layer.document.geometry), saved ?? FieldProject.toSlots(layer.document));
        const { doc, notices, expanded } = candidate;
        const verified = FldFormat.verify(doc, { allowWarnings: true });
        const name = layer.name;
        if (expanded) warnings.push(name + ": geometry expanded to retain all occupied positions.");
        if (notices.length || FldFormat.validate(doc).length)
          warnings.push(name + ": review the layout before instrument use.");
        return { name, data: verified.bytes };
      } catch (err) { throw Error(layer.name + ": " + err.message); }
    });
    downloadFile("cellenONE-field-files.zip", fieldFilesZip(entries), status,
      `${entries.length} field file${entries.length === 1 ? "" : "s"} ready in one ZIP.` +
      (warnings.length ? " " + warnings.join(" ") : ""));
  } catch (err) { status.textContent = "Could not export all field files. " + err.message; }
}
$("exportSessionFields").onclick = () => downloadSessionFields($("startupStatus"));
$("startupDialog").addEventListener("cancel", (e) => { if (app.initializing) e.preventDefault(); });
$("returnToSession").onclick = () => $("startupDialog").close();
$("newBlank").onclick = () => {
  if (replaceSession([{ doc: blankDocument() }])) setTab("target");
};
$("startupFiles").onclick = () => $("importFld").click();
$("startupTemplates").onclick = () => { $("startupDialog").close(); setTab("templates"); };
$("openTemplate").onclick = () => {
  try {
    if (replaceSession(unpackTemplate(selectedTemplate), selectedTemplate)) setTab("target");
  } catch (e) { $("templateStatus").textContent = e.message; }
};
let templateDraft;
function prepareTemplateForm(files, { importing = false, name = "", referenceFile, existingTemplate } = {}) {
  const entries = sortTemplateFiles(files);
  templateDraft = { files: entries, importing, existingTemplate };
  $("nameTemplateTitle").textContent = existingTemplate ? "Edit template" : importing ? "Import template" : "Save as template";
  $("confirmSaveTemplate").textContent = existingTemplate ? "Save changes" : importing ? "Import template" : "Save template";
  $("newTemplateName").readOnly = !!existingTemplate;
  $("newTemplateName").value = name;
  $("saveTemplateStatus").textContent = "";

  const reference = $("importTemplateReference");
  const updateReferenceOptions = (preferred) => {
    const candidates = entries.flatMap((file, index) => file.role === "dmso" ? [index] : []);
    reference.replaceChildren(new Option("No designated reference", ""), ...entries.flatMap((file, index) =>
      file.role === "moat" ? [] : [new Option(file.name, String(index))]));
    reference.value = [...reference.options].some((option) => option.value === preferred)
      ? preferred : candidates.length === 1 ? String(candidates[0]) : "";
  };
  $("importTemplateRoles").replaceChildren(...entries.map((entry) => {
    const row = document.createElement("div");
    row.className = "template-file-row";
    const filename = document.createElement("input"), select = document.createElement("select");
    filename.value = entry.name;
    filename.required = true;
    filename.setAttribute("aria-label", "Filename for " + entry.name);
    select.setAttribute("aria-label", "Role for " + entry.name);
    select.replaceChildren(...Object.entries(FieldExperiment.roles).map(([role, name]) => new Option(name, role)));
    select.value = entry.role;
    select.onchange = () => { entry.role = select.value; updateReferenceOptions(reference.value); };
    filename.oninput = () => { entry.name = filename.value; updateReferenceOptions(reference.value); };
    row.append(filename, select);
    return row;
  }));
  updateReferenceOptions(referenceFile ? String(entries.indexOf(referenceFile)) : existingTemplate ? "" : undefined);
  $("nameTemplateDialog").showModal();
}
$("saveTemplate").onclick = () => {
  try {
    const { files, referenceFile } = snapshotTemplateFiles();
    prepareTemplateForm(files, { name: app.experiment?.name ? app.experiment.name + " copy" : "", referenceFile });
  } catch (err) { $("templateStatus").textContent = "Could not prepare template. " + err.message; }
};
$("editTemplate").onclick = () => {
  if (!selectedTemplate || deletingTemplate) return;
  const template = selectedTemplate;
  const files = template.files.map((file) => ({ ...file }));
  prepareTemplateForm(files, { name: template.name, referenceFile: files[template.reference], existingTemplate: template });
};
$("cancelSaveTemplate").onclick = () => $("nameTemplateDialog").close();
$("templateForm").onsubmit = async (e) => {
  e.preventDefault();
  const name = $("newTemplateName").value.trim(), button = $("confirmSaveTemplate");
  if (!name) { $("saveTemplateStatus").textContent = "Enter a template name."; return; }
  button.disabled = true;
  try {
    const choice = $("importTemplateReference").value;
    const reference = choice === "" ? null : Number(choice);
    const { importing, existingTemplate } = templateDraft;
    const names = new Set();
    const files = templateDraft.files.map((file) => {
      const filename = fieldFilename(file.name), key = filename.toLowerCase();
      if (names.has(key)) throw Error("Use unique filenames. " + filename + " appears more than once.");
      names.add(key);
      return { ...file, name: filename };
    });
    if (existingTemplate) {
      const updated = orderTemplate({ ...existingTemplate, files, reference });
      const bundled = existingTemplate.id === builtinTemplate.id;
      await ProjectRecovery.updateTemplate(updated, bundled);
      if (bundled) builtinTemplate = updated;
      else localTemplates = localTemplates.map((template) => template.id === updated.id ? updated : template);
      selectedTemplate = updated;
      $("templateDownloadStatus").textContent = "";
      renderTemplates();
    } else await storeTemplate({ format: templateFormat, name, id: crypto.randomUUID(), reference, files });
    $("nameTemplateDialog").close();
    $("templateStatus").textContent = existingTemplate ? `Updated ${name}.`
      : importing ? `Imported ${name}.` : `Saved ${name} in this browser.`;
  } catch (e) { $("saveTemplateStatus").textContent = e.message; }
  finally { button.disabled = false; }
};
$("exportTemplate").onclick = () => {
  const status = $("templateDownloadStatus");
  try {
    const template = selectedTemplate;
    if (!template?.files.length) return;
    downloadFile(template.name + ".zip", fieldFilesZip(template.files), status,
      `Template ZIP ready with ${template.files.length} native field file${template.files.length === 1 ? "" : "s"}.`);
  } catch (err) { status.textContent = "Could not download template. " + err.message; }
};
$("deleteTemplate").onclick = async () => {
  const template = selectedTemplate;
  if (deletingTemplate || !template ||
      !confirm(`Delete the saved template “${template.name}” from this browser?`)) return;
  deletingTemplate = $("deleteTemplate").disabled = true;
  let deletedSelection = false;
  try {
    if (template === builtinTemplate) {
      await ProjectRecovery.hideBundledTemplate(template.id);
      builtinTemplateDeleted = true;
    } else {
      await ProjectRecovery.deleteTemplate(template.id);
      localTemplates = localTemplates.filter((item) => item !== template);
    }
    deletedSelection = selectedTemplate === template;
    if (deletedSelection) $("templateDownloadStatus").textContent = "";
    $("templateStatus").textContent = `Deleted ${template.name}.`;
  } catch (err) {
    $("templateStatus").textContent = "Could not delete template. " + err.message;
  } finally {
    deletingTemplate = false;
    renderTemplates();
    if (deletedSelection && state.tab === "templates")
      ($("templateFolders").querySelector('[aria-pressed="true"]') || $("importTemplate")).focus();
  }
};
$("importTemplate").onchange = async (e) => {
  const files = [...e.target.files];
  e.target.value = "";
  if (!files.length) return;
  try {
    if (files.length === 1 && /\.json$/i.test(files[0].name)) {
      const template = JSON.parse(await files[0].text());
      unpackTemplate(template);
      await storeTemplate({ ...template, id: crypto.randomUUID() });
      $("templateStatus").textContent = `Imported ${template.name}.`;
      return;
    }
    const entries = [], names = new Set();
    for (const file of files) {
      if (!/\.fld$/i.test(file.name)) throw Error("Select only native .fld files.");
      const key = file.name.toLowerCase();
      if (names.has(key)) throw Error("Use unique filenames: " + file.name);
      names.add(key);
      try {
        const doc = FldFormat.parse(await file.arrayBuffer(), file.name);
        const issues = FldFormat.validate(doc).filter((issue) => !issue.includes("multi-source .fld encoding"));
        if (issues.length) throw Error(issues[0]);
        entries.push({ name: file.name, role: FieldExperiment.roleFor(doc), text: doc.source.raw });
      } catch (err) { throw Error(file.name + ": " + err.message); }
    }
    prepareTemplateForm(entries, { importing: true });
  } catch (err) { $("templateStatus").textContent = "Could not import template. " + err.message; }
};
startupRecovery.then((resume) => {
  if (resume) {
    $("restoreLocal").hidden = false;
    $("restoreLocal").onclick = () => {
      resume();
      $("startupDialog").close();
      renderExperimentWarning();
      if (app.experiment) { $("reviewScope").value = "experiment"; runExperimentChecks(); setTab("review"); }
    };
  }
});
ProjectRecovery.templates().then((templates) => {
  const bundled = templates.find((template) => template.id === builtinTemplate.id);
  builtinTemplateDeleted = !!bundled?.deleted;
  if (bundled && !builtinTemplateDeleted) builtinTemplate = orderTemplate(bundled);
  const known = new Set(localTemplates.map((template) => template.id));
  localTemplates.push(...templates
    .filter((template) => template.id !== builtinTemplate.id && !template.deleted && !known.has(template.id))
    .map(orderTemplate));
}).catch(() => {
  $("templateStatus").textContent = "Local template storage is unavailable in this browser.";
}).finally(() => {
  loadingTemplates = false;
  if (state.tab === "templates") renderTemplates();
});
$("startupDialog").showModal();

let requestedMode;
function applyDispenseMode(mode, value) {
  if (app.compareIds.size) return;
  change("Change dispensing mode", () => {
    currentLayer().document.mode = productionMode = mode;
    for (const field of fields) for (const [key, spot] of field)
      field.set(key, pack(links(spot).map((link) => ({ ...link, value }))));
    updateFileUI();
    $("drops").value = value;
  });
}
$("dispenseMode").onchange = (e) => {
  requestedMode = e.target.value;
  e.target.value = productionMode;
  const count = fields.reduce((n, field) => n + [...field.values()]
    .reduce((sum, spot) => sum + links(spot).length, 0), 0);
  if (!count) { applyDispenseMode(requestedMode, "1"); return; }
  const drops = requestedMode === "drops";
  $("modePreview").textContent = `Apply a new value to ${count.toLocaleString()} dispenses. Source wells and positions stay the same.` +
    (drops ? " Each source dispense will use one drop." : "");
  $("modeVolumeLabel").hidden = drops;
  $("modeVolume").disabled = drops;
  $("modeVolume").required = !drops;
  $("modeVolume").value = "";
  $("modeVolume").setCustomValidity("");
  $("modeDialog").showModal();
};
$("cancelMode").onclick = () => $("modeDialog").close();
$("modeVolume").oninput = () => $("modeVolume").setCustomValidity("");
$("modeForm").onsubmit = (e) => {
  e.preventDefault();
  const volume = $("modeVolume");
  if (requestedMode === "volume" && !(Number(volume.value) > 0)) {
    volume.setCustomValidity("Enter a volume greater than zero.");
    volume.reportValidity();
    return;
  }
  $("modeDialog").close();
  applyDispenseMode(requestedMode, requestedMode === "drops" ? "1" : volume.value);
};
const previousUpdateStatus = updateStatus;
let warningRevision = -1, warningLayer;
updateStatus = () => {
  previousUpdateStatus();
  if (state.tab === "review" && $("reviewScope").value === "experiment")
    $("footerStatus").textContent = `${app.layers.length} loaded files · ${r3.history.length} undo steps`;
  if (warningRevision !== r3.revision || warningLayer !== app.activeId) {
    warningRevision = r3.revision;
    warningLayer = app.activeId;
    renderExperimentWarning();
  }
};
updateDispenseInputs();

function placePopup(popup, anchor) {
  const margin = 8, gap = 5;
  const width = document.documentElement.clientWidth;
  const height = document.documentElement.clientHeight;
  const below = Math.max(0, height - anchor.bottom - gap - margin);
  const above = Math.max(0, anchor.top - gap - margin);
  popup.style.maxWidth = Math.max(1, width - 2 * margin) + "px";
  popup.style.maxHeight = Math.max(1, height - 2 * margin) + "px";
  const opensAbove = popup.offsetHeight > below && above > below;
  popup.style.maxHeight = Math.max(1, opensAbove ? above : below) + "px";
  popup.style.left = Math.max(margin, Math.min(anchor.left, width - popup.offsetWidth - margin)) + "px";
  popup.style.top = (opensAbove ? anchor.top - gap - popup.offsetHeight : anchor.bottom + gap) + "px";
}

let closeOpenHelp, repositionOpenHelp;
function attachHelp(trigger, description, { tab = false, container = trigger.parentNode, id } = {}) {
  const tip = document.createElement("span");
  tip.id = id || "help-" + trigger.id;
  tip.className = "help-text";
  tip.setAttribute("role", "tooltip");
  tip.popover = "manual";
  tip.textContent = description;
  container.append(tip);
  trigger.setAttribute("aria-describedby", tip.id);
  let pinned = false;
  const hide = () => {
    if (tip.matches(":popover-open")) tip.hidePopover();
    if (!tab) trigger.setAttribute("aria-expanded", "false");
    pinned = false;
    if (closeOpenHelp === hide) {
      closeOpenHelp = null;
      repositionOpenHelp = null;
    }
  };
  const show = () => {
    if (closeOpenHelp && closeOpenHelp !== hide) closeOpenHelp();
    if (!tip.matches(":popover-open")) tip.showPopover();
    closeOpenHelp = hide;
    repositionOpenHelp = () => {
      const rect = trigger.getBoundingClientRect();
      if (!rect.width || rect.bottom <= 0 || rect.top >= innerHeight) hide();
      else placePopup(tip, rect);
    };
    repositionOpenHelp();
    if (!tab) trigger.setAttribute("aria-expanded", "true");
  };
  trigger.addEventListener("pointerenter", (event) => { if (event.pointerType !== "touch") show(); });
  trigger.addEventListener("pointerleave", () => {
    if (!pinned && !trigger.matches(":focus-visible")) hide();
  });
  trigger.addEventListener("focus", () => { if (trigger.matches(":focus-visible")) show(); });
  trigger.addEventListener("blur", hide);
  trigger.addEventListener("click", (event) => {
    if (tab && event.pointerType !== "touch") {
      if (trigger.matches(":hover, :focus-visible")) show();
      return;
    }
    if (tab && !event.helpForActiveTab) return;
    if (pinned) hide();
    else { pinned = true; show(); }
  });
  if (tab) trigger.addEventListener("click", (event) => {
    event.helpForActiveTab = trigger.getAttribute("aria-selected") === "true";
  }, true);
  trigger.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && tip.matches(":popover-open")) {
      event.stopPropagation();
      hide();
    }
  });
}
window.addEventListener("resize", () => repositionOpenHelp?.());
window.addEventListener("scroll", () => repositionOpenHelp?.(), true);

function addHelp(control, description) {
  if (!control || control.type === "hidden") return;
  const wrapper = document.createElement("span"), button = document.createElement("button");
  wrapper.className = "setting-help";
  button.type = "button";
  button.className = "help-trigger";
  button.textContent = "?";
  const label = control.labels?.[0]?.textContent.trim() || control.textContent.trim() || control.getAttribute("aria-label") || "setting";
  button.setAttribute("aria-label", "Help for " + label);
  button.setAttribute("aria-expanded", "false");
  wrapper.append(button);
  const labelElement = control.closest("label");
  if (labelElement?.closest(".geometry")) {
    const row = document.createElement("div");
    row.className = "geometry-setting";
    labelElement.before(row);
    row.append(labelElement, wrapper);
  } else if (control.closest(".startup-choices")) {
    const row = document.createElement("div");
    row.className = "startup-choice";
    control.before(row);
    row.append(control, wrapper);
  } else (labelElement || control).after(wrapper);
  attachHelp(button, description, { id: "help-" + (control.id || label.toLowerCase().replace(/\W+/g, "-")) });
}
const helpText = {
  newBlank: "Start with the native AllCells geometry and no source assignments.",
  startupFiles: "Load one file or select several files together. Each becomes an independent layer.",
  openSavedSession: "Reopen the project JSON downloaded through Session → Save current session. It restores your loaded field files, edits, and settings.",
  startupTemplates: "Open a saved setup with its files, step roles, and expected DMSO coverage.",
  openTemplate: "Open editable copies of all files in this folder.",
  saveTemplate: "Save a snapshot of the current layouts and DMSO coverage as a new template.",
  startX: "Native distance from the left origin, in micrometers.",
  startY: "Native distance from the upper origin, in micrometers.",
  gapX: "Spacing between target fields. Changing this replaces the X gap list.",
  gapY: "Spacing between slides. Changing this replaces the Y gap list.",
  fieldCount: "Number of target fields placed side by side on each slide.",
  slideCount: "Number of slides in the instrument layout.",
  rows: "Size of the first native spot index, called Pattern X in the field file.",
  cols: "Size of the second native spot index, called Pattern Y in the field file.",
  pitchX: "Distance between spots along the first index. Field gaps apply between fields.",
  pitchY: "Distance between spots along the second index. Slide gaps apply between slides.",
  dispenseMode: "Drop mode stores one entry for each drop. Volume mode stores an amount in picoliters for each dispense.",
  drops: "In Drop mode, paint or assign this many drops for each selected source well. In Volume mode, enter the pL per dispense.",
  reviewScope: "Inspect the active file or compare every loaded file with the experiment reference.",
  reviewTargetField: "Filter findings to one numbered field. Export inclusion is independent.",
  experimentReference: "The DMSO reference defines the positions used to measure coverage.",
  exportSelection: "Choose which target fields to include in the active file's .fld export.",
};
for (const [id, description] of Object.entries(helpText)) addHelp($(id), description);

