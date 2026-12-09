// Comparison keeps the active document and its export selection intact.
var comparedSpots, targetComparisonSpots;
const compareChoices = new Set();
const mergeChoices = new Set();
const mergeGeometryIssue = "Native geometry differs from the active file.";
function fileColor(layer) {
  if (layer.colorIndex == null)
    layer.colorIndex = Math.max(-1, ...app.layers.map((l) => l.colorIndex ?? -1)) + 1;
  return `hsl(${(layer.colorIndex * 137.508 + 213) % 360} 68% 44%)`;
}
function fileSwatch(layer) {
  const swatch = document.createElement("span");
  swatch.className = "file-swatch";
  swatch.style.backgroundColor = fileColor(layer);
  swatch.setAttribute("aria-hidden", "true");
  return swatch;
}
function alignedLayers() {
  const anchor = { geometry: nativeGeometry() };
  return app.layers.filter((layer) => layer === currentLayer() || FldFormat.aligned(anchor, layer.document));
}
function spotMembers(layers, slot) {
  const index = nativeNumber(slot) - 1;
  const result = new Map();
  for (const layer of layers) {
    const entries = layer === currentLayer()
      ? fields[slot] : Object.entries(layer.document.fields[index]?.spots || {});
    for (const [key, spot] of entries) {
      if (!inGrid(key)) continue;
      const members = result.get(key) || [];
      members.push({ layer, assignments: layer === currentLayer() ? links(spot) : spot });
      result.set(key, members);
    }
  }
  return result;
}
function compareLayers() {
  return alignedLayers().filter((layer) => app.compareIds.has(layer.id));
}
function comparisonBlankReference(layers) {
  const reference = resolveReference(app.layers);
  return layers.some(({ id }) => id === reference) &&
    layers.some(({ id, role }) => id !== reference && role === "cells") ? reference : null;
}
function comparisonBlanks(spots, reference) {
  const blanks = new Set();
  if (reference) for (const [key, members] of spots)
    if (members.some(({ layer }) => layer.id === reference) &&
        !members.some(({ layer }) => layer.id !== reference && layer.role === "cells"))
      blanks.add(key);
  return blanks;
}
function drawComparisonBlanks(chart, keys, dx, dy, left = 0, top = 0) {
  if (!keys.size) return;
  const ctx = chart.getContext("2d");
  ctx.save();
  for (const key of keys) {
    const [row, col] = keyParts(key);
    drawReviewMark(ctx, "blank", left + (col - .5) * dx, top + (row - .5) * dy, Math.min(dx, dy));
  }
  ctx.restore();
}
function updateComparisonBlankLegend(reference) {
  for (const item of document.querySelectorAll("[data-comparison-blank-key]")) item.hidden = !reference;
}
function setComparison(idsToCompare = []) {
  app.compareIds = new Set(idsToCompare);
  document.body.classList.toggle("comparing", app.compareIds.size > 0);
  $("exportSelection").disabled = app.compareIds.size > 0;
  $("hover").textContent = app.compareIds.size ? "Select a spot to see which files use it." : "Select a well, then click or drag to paint.";
  for (const selector of [".geometry", ".clipboard-bar", ".paint-panel", ".field-layout > .panel:first-child", ".find-bar"])
    document.querySelectorAll(selector).forEach((element) => { element.inert = app.compareIds.size > 0; });
  hideSpotPopup();
  updateFileUI();
  const legend = $("compareLegend");
  legend.hidden = !app.compareIds.size;
  const layers = compareLayers();
  const items = layers.map((layer) => {
    const item = document.createElement("span");
    item.append(fileSwatch(layer), layer.name);
    return item;
  });
  if (layers.length) {
    const blankKey = reviewLegendItem(reviewSymbols.blank);
    blankKey.dataset.comparisonBlankKey = "";
    items.push(blankKey);
  }
  legend.replaceChildren(...items);
  $("targetCompareLegend")?.replaceChildren(...items.map((item) => item.cloneNode(true)));
  refresh();
}
function openFileForEditing(id, key = null) {
  const slot = state.field, wasComparing = app.compareIds.size > 0;
  const exportFields = new Set(state.bulk);
  const compatible = alignedLayers().some((layer) => layer.id === id);
  if (wasComparing) setComparison();
  if (id !== app.activeId) {
    mergeChoices.clear();
    activate(id);
  }
  if (compatible && (wasComparing || key)) {
    if (wasComparing) {
      state.bulk = exportFields;
      lastSnapshot.bulk = [...state.bulk];
    }
    selectField(slot);
  }
  if (key) {
    setTab("field");
    setTool("select");
    requestAnimationFrame(() => selectSpot(key, true));
  }
  $("fileManager").close();
  scheduleRecovery();
}
function occupiedOutsideGeometry(layer) {
  const geometry = layer.document.geometry;
  return layer.viewState?.fields.some((spots, slot) => spots.length && (
    slot % 4 >= geometry.fieldsX || Math.floor(slot / 4) >= geometry.fieldsY ||
    spots.some(([key]) => {
      const [row, col] = keyParts(key);
      return row < 1 || col < 1 || row > geometry.rows || col > geometry.cols;
    })
  ));
}
function unloadFile(layer) {
  syncLayer();
  if ((FldFormat.dataSignature(layer.document) !== layer.document.source.signature ||
      occupiedOutsideGeometry(layer) || layer.roleEdited || layer.nameEdited ||
      !same(layer.viewState?.protected || [], layer.originalState?.protected || [])) &&
      !confirm(`Unload ${layer.name} and discard its unsaved changes?`)) return;
  if (app.compareIds.size) setComparison();
  compareChoices.delete(layer.id);
  mergeChoices.delete(layer.id);
  if (app.referenceId === layer.id) app.referenceId = null;
  r3.history = r3.history.filter((entry) => entry.before.layerId === undefined || entry.before.layerId !== layer.id);
  r3.redo = r3.redo.filter((entry) => entry.before.layerId === undefined || entry.before.layerId !== layer.id);
  app.layers = app.layers.filter((l) => l !== layer);
  app.experimentRevision++;
  if (!app.layers.length) {
    $("fileManager").close();
    replaceSession([{ doc: blankDocument(), example: true }], null, { force: true });
    app.initializing = true;
    saveRecovery(true);
    setTab("target");
    $("returnToSession").hidden = true;
    $("sessionDownloads").hidden = true;
    $("startupStatus").textContent = "";
    $("startupDialog").showModal();
    return;
  }
  if (app.activeId === layer.id) {
    app.activeId = null;
    activate(app.layers[0].id);
  }
  renderExperimentWarning();
  refresh();
  scheduleRecovery();
  renderFileManager();
}
function fileCheck(label, layer, values, disabled, reason) {
  const wrapper = document.createElement("label"), input = document.createElement("input");
  input.type = "checkbox";
  input.setAttribute("aria-label", label + " " + layer.name);
  input.checked = !disabled && values.has(layer.id);
  input.disabled = disabled;
  input.onchange = () => {
    if (input.checked) values.add(layer.id);
    else values.delete(layer.id);
    updateFileManagerActions();
  };
  wrapper.append(input, " " + label);
  if (reason) {
    const hint = document.createElement("span");
    hint.className = "sub";
    hint.textContent = reason;
    wrapper.append(hint);
  }
  return wrapper;
}
function updateFileManagerActions() {
  const compare = alignedLayers().filter((l) => compareChoices.has(l.id)).length;
  const merge = app.layers.filter((layer) =>
    layer !== currentLayer() && mergeChoices.has(layer.id) &&
    !FieldProject.mergeCompatibilityIssue(currentLayer().document, layer.document)).length;
  for (const [id, label, count, enabled] of [
    ["compareFiles", "Compare selected files", compare, compare >= 2],
    ["mergeFiles", "Merge selected into active file", merge + 1, merge > 0 && !app.compareIds.size],
  ]) {
    const button = $(id);
    button.disabled = !enabled;
    button.classList.toggle("primary", enabled);
    button.textContent = enabled ? label + " (" + count + ")" : label;
  }
}
function managedFilesChanged() {
  app.metadataEdited = true;
  app.experimentRevision++;
  r3.revision++;
  app.lastReport = null;
  if (app.compareIds.size) setComparison([...app.compareIds]);
  else refresh();
  renderExperimentWarning();
  renderFileManager();
  scheduleRecovery();
}
function moveLoadedFile(layer, index) {
  const from = app.layers.indexOf(layer);
  if (from < 0 || from === index || index < 0 || index >= app.layers.length) return;
  app.layers.splice(from, 1);
  app.layers.splice(index, 0, layer);
  managedFilesChanged();
  $("fileManagerStatus").textContent = `Moved ${layer.name} to position ${index + 1}.`;
  document.querySelector(`[data-layer-id="${CSS.escape(layer.id)}"] .file-reorder-handle`)?.focus();
}
let draggingLayer = null;
function clearFileDropMarker() {
  $("layerList").querySelectorAll("[data-drop-side]").forEach((item) => delete item.dataset.dropSide);
}
function addFileReorder(row, layer) {
  const handle = document.createElement("button");
  handle.type = "button";
  handle.className = "file-reorder-handle";
  handle.textContent = "↕";
  handle.setAttribute("aria-label", "Reorder " + layer.name);
  handle.title = "Drag to reorder or press an arrow key";
  handle.disabled = app.layers.length < 2;
  handle.draggable = !handle.disabled;
  handle.ondragstart = (event) => {
    draggingLayer = layer;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", layer.id);
  };
  handle.ondragend = () => { draggingLayer = null; clearFileDropMarker(); };
  handle.onkeydown = (event) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    moveLoadedFile(layer, app.layers.indexOf(layer) + (event.key === "ArrowUp" ? -1 : 1));
  };
  const afterRow = (event) => {
    const rect = row.getBoundingClientRect();
    return event.clientY >= rect.top + rect.height / 2;
  };
  row.ondragover = (event) => {
    if (!draggingLayer) return;
    event.preventDefault();
    clearFileDropMarker();
    if (draggingLayer !== layer) row.dataset.dropSide = afterRow(event) ? "after" : "before";
  };
  row.ondrop = (event) => {
    if (!draggingLayer) return;
    event.preventDefault();
    const moved = draggingLayer, from = app.layers.indexOf(moved);
    const insertion = app.layers.indexOf(layer) + Number(afterRow(event));
    draggingLayer = null;
    clearFileDropMarker();
    if (moved !== layer) moveLoadedFile(moved, insertion - Number(from < insertion));
  };
  return handle;
}

document.body.insertAdjacentHTML("beforeend", `
  <dialog id="renameFieldDialog" aria-labelledby="renameFieldTitle">
    <form id="renameFieldForm">
      <h2 id="renameFieldTitle">Rename field file</h2>
      <label>Filename <input id="renameFieldName" required autofocus></label>
      <p id="renameFieldStatus" role="status"></p>
      <div class="row"><button type="button" id="cancelRenameField">Cancel</button>
      <button class="primary" type="submit">Rename</button></div>
    </form>
  </dialog>`);
let renameLayer;
function openFieldRename(layer) {
  renameLayer = layer;
  $("renameFieldName").value = layer.name;
  $("renameFieldStatus").textContent = "";
  $("renameFieldDialog").showModal();
  $("renameFieldName").select();
}
$("cancelRenameField").onclick = () => $("renameFieldDialog").close();
$("renameFieldForm").onsubmit = (event) => {
  event.preventDefault();
  try {
    const layer = renameLayer;
    const name = fieldFilename($("renameFieldName").value);
    if (app.layers.some((item) => item !== layer && item.name.toLowerCase() === name.toLowerCase()))
      throw Error("A loaded file already uses that name.");
    $("renameFieldDialog").close();
    if (name === layer.name) return;
    layer.name = layer.document.name = name;
    layer.nameEdited = true;
    if (layer === currentLayer()) updateFileUI();
    managedFilesChanged();
    $("fileManagerStatus").textContent = `Renamed to ${name}.`;
    document.querySelector(`[data-layer-id="${CSS.escape(layer.id)}"] .loaded-file-name`)?.focus();
  } catch (err) { $("renameFieldStatus").textContent = err.message; }
};

function renderFileManager() {
  syncLayer();
  const base = currentLayer();
  $("layerList").replaceChildren(...app.layers.map((layer) => {
    const row = document.createElement("div");
    row.className = "file-manager-row";
    row.dataset.layerId = layer.id;
    const info = document.createElement("div");
    const active = layer === base;
    const name = templateButton(layer.name, () => openFileForEditing(layer.id));
    name.className = "loaded-file-name";
    info.append(addFileReorder(row, layer), fileSwatch(layer), name);
    const description = document.createElement("p");
    description.className = "sub";
    description.textContent = [active ? "Active file" : "", layer.document.mode === "drops" ? "Drop" : "Volume (pL)"]
      .filter(Boolean).join(" · ");
    info.append(description);
    const geometryMismatch = !FldFormat.aligned(base.document, layer.document);
    const issue = FieldProject.mergeCompatibilityIssue(base.document, layer.document);
    const compare = fileCheck("Compare", layer, compareChoices, geometryMismatch, geometryMismatch ? mergeGeometryIssue : "");
    const merge = fileCheck("Merge", layer, mergeChoices, active || !!issue || !!app.compareIds.size,
      active ? "Merge base" : issue);
    if (geometryMismatch) compareChoices.delete(layer.id);
    if (issue || active) mergeChoices.delete(layer.id);
    const unload = templateButton("Unload", () => unloadFile(layer));
    unload.setAttribute("aria-label", "Unload " + layer.name);
    const duplicate = templateButton("Duplicate", () => duplicateLoadedFile(layer));
    duplicate.setAttribute("aria-label", "Duplicate " + layer.name);
    const rename = templateButton("Rename", () => openFieldRename(layer));
    rename.setAttribute("aria-label", "Rename " + layer.name);
    const actions = document.createElement("div");
    actions.className = "loaded-file-actions";
    actions.append(rename, duplicate, unload);
    row.append(info, compare, merge, actions);
    return row;
  }));
  updateFileManagerActions();
}
function addManagedFile(doc, options) {
  if (app.compareIds.size) setComparison();
  mergeChoices.clear();
  addDocument(doc, options);
  scheduleRecovery();
  renderFileManager();
  $("fileManagerStatus").textContent = `Added ${doc.name}.`;
}
function availableFieldName(stem) {
  const names = new Set(app.layers.map((layer) => layer.name.toLowerCase()));
  let name = stem + ".fld";
  for (let suffix = 2; names.has(name.toLowerCase()); suffix++)
    name = `${stem} (${suffix}).fld`;
  return name;
}
function duplicateLoadedFile(layer) {
  try {
    syncLayer();
    const doc = clone(layer.document);
    doc.name = availableFieldName(layer.name.replace(/\.fld$/i, "") + " copy");
    const reference = resolveReference(app.layers);
    if (reference && layer.role === "dmso") app.referenceId = reference;
    addManagedFile(doc, { role: layer.role, viewState: clone(layer.viewState) });
  } catch (err) { $("fileManagerStatus").textContent = err.message; }
}
$("addBlankFile").onclick = () => {
  try {
    const doc = blankDocument();
    doc.name = availableFieldName("Untitled");
    addManagedFile(doc);
  } catch (err) { $("fileManagerStatus").textContent = err.message; }
};
$("activeFilename").onclick = () => {
  $("fileManagerStatus").textContent = "";
  renderFileManager();
  $("fileManager").showModal();
};
$("closeFiles").onclick = () => $("fileManager").close();
$("downloadManagedFiles").onclick = () => downloadSessionFields($("fileManagerStatus"));
$("compareFiles").onclick = () => {
  const selected = alignedLayers().filter((layer) => compareChoices.has(layer.id));
  if (selected.length < 2) return;
  $("fileManager").close();
  setComparison(selected.map((layer) => layer.id));
  if (state.tab !== "target" && state.tab !== "field") setTab("target");
};
$("mergeFiles").onclick = () => {
  if (app.compareIds.size) return;
  try {
    syncLayer();
    const base = currentLayer(), selected = app.layers.filter((l) => l !== base && mergeChoices.has(l.id));
    if (!selected.length) return;
    if ([base, ...selected].some(occupiedOutsideGeometry))
      throw Error("Merge blocked: a selected file contains positions outside its current geometry.");
    const result = FieldProject.merge(base.document, selected.map((l) => ({ doc: l.document })));
    result.doc.name = base.name.replace(/\.fld$/i, "") + "_merged.fld";
    addDocument(result.doc, { role: base.role });
    mergeChoices.clear();
    scheduleRecovery();
    renderFileManager();
    $("fileManagerStatus").textContent = `Created ${result.doc.name}. Kept ${result.conflicts.length} overlapping assignments from the earlier files, starting with the base.`;
  } catch (err) { $("fileManagerStatus").textContent = err.message; }
};

document.body.insertAdjacentHTML("beforeend", '<div id="spotFilesPopup" class="spot-files-popup" aria-label="Files at this position" hidden></div>');
let pinnedSpot = null;
function hideSpotPopup() {
  if (!$("spotFilesPopup")) return;
  pinnedSpot = null;
  $("spotFilesPopup").hidden = true;
}
function showSpotPopup(key, members, pointer, pinned = false) {
  const popup = $("spotFilesPopup");
  if (!members?.length) { hideSpotPopup(); return; }
  const heading = document.createElement("strong");
  heading.textContent = `Spot ${key} · Field ${nativeNumber(state.field)}`;
  popup.replaceChildren(heading, ...members.map(({ layer, assignments }) => {
    const line = document.createElement("div");
    const amount = layer.document.mode === "volume" ? " pL" : " drop(s)";
    const info = document.createElement("span");
    info.textContent = assignments.map((a) => `${a.well} · ${a.value}${amount}`).join(", ");
    const name = app.compareIds.size
      ? templateButton(layer.name, () => openFileForEditing(layer.id, key))
      : document.createTextNode(layer.name);
    line.append(fileSwatch(layer), name, info);
    return line;
  }));
  if (comparedBlankSpots.has(key)) {
    const note = document.createElement("div");
    note.textContent = "Blank spot · DMSO present, no cell dispense.";
    heading.after(note);
  }
  if (pinned) {
    const close = templateButton("Close", hideSpotPopup);
    popup.append(close);
  }
  popup.hidden = false;
  popup.style.left = Math.max(8, Math.min(pointer.clientX + 10, innerWidth - popup.offsetWidth - 8)) + "px";
  const below = pointer.clientY + 12;
  popup.style.top = Math.max(8, below + popup.offsetHeight > innerHeight ? pointer.clientY - popup.offsetHeight - 8 : below) + "px";
  if (pinned) {
    pinnedSpot = key;
    popup.querySelector("button")?.focus({ preventScroll: true });
  }
}
function setFieldLegend() {
  const legend = $("spotSummary");
  legend.hidden = app.compareIds.size > 0;
  legend.textContent = "● One well · ◕ Multiple wells · 🌈 More than 10 wells";
}
const drawBeforeFileComparison = drawField;
let otherFileSpots = new Map(), comparedBlankSpots = new Set();
drawField = () => {
  if (!currentLayer()) return;
  const layers = app.compareIds.size ? compareLayers() : [];
  const reference = comparisonBlankReference(layers);
  comparedSpots = app.compareIds.size ? spotMembers(layers, state.field) : null;
  comparedBlankSpots = comparisonBlanks(comparedSpots, reference);
  updateComparisonBlankLegend(reference);
  drawBeforeFileComparison();
  const zoom = +$("fieldZoom").value;
  $("fieldOtherFileSpots").checked = u4.showOtherFileSpots;
  otherFileSpots = new Map();
  if (comparedSpots) drawComparisonBlanks(canvas, comparedBlankSpots, zoom, zoom, 40, 34);
  else if (u4.showOtherFileSpots) {
    otherFileSpots = spotMembers(alignedLayers().filter((l) => l !== currentLayer()), state.field);
    const ctx = canvas.getContext("2d");
    ctx.strokeStyle = "#647e91";
    ctx.lineWidth = 1;
    for (const key of otherFileSpots.keys()) {
      if (fields[state.field].has(key)) continue;
      const [row, col] = keyParts(key);
      ctx.strokeRect(40 + (col - 1) * zoom + 1, 34 + (row - 1) * zoom + 1, zoom - 2, zoom - 2);
    }
  }
  setFieldLegend();
};
const targetBeforeFileComparison = renderTarget;
renderTarget = () => {
  if (!currentLayer()) return;
  const layers = app.compareIds.size ? compareLayers() : [];
  const reference = comparisonBlankReference(layers);
  targetComparisonSpots = app.compareIds.size
    ? new Map(ids().map((slot) => [slot, spotMembers(layers, slot)])) : null;
  updateComparisonBlankLegend(reference);
  targetBeforeFileComparison();
  $("targetOtherFileSpots").checked = u4.showOtherFileSpots;
  if (!targetComparisonSpots) {
    if (!u4.showOtherFileSpots) return;
    const others = alignedLayers().filter((layer) => layer !== currentLayer());
    if (!others.length) return;
    const g = geo();
    for (const tile of $("slides").querySelectorAll(".field-tile")) {
      const slot = +tile.dataset.field, chart = tile.querySelector("canvas");
      const dx = chart.width / g.cols, dy = chart.height / g.rows;
      const ctx = chart.getContext("2d");
      ctx.strokeStyle = "#647e91";
      for (const key of spotMembers(others, slot).keys()) {
        if (fields[slot].has(key)) continue;
        const [row, col] = keyParts(key);
        ctx.strokeRect((col - 1) * dx, (row - 1) * dy, dx, dy);
      }
    }
    return;
  }
  const g = geo();
  let selectedBlankCount = 0;
  for (const tile of $("slides").querySelectorAll(".field-tile")) {
    const slot = +tile.dataset.field;
    const spots = targetComparisonSpots.get(slot), count = spots.size;
    const blanks = comparisonBlanks(spots, reference), chart = tile.querySelector("canvas");
    drawComparisonBlanks(chart, blanks, chart.width / g.cols, chart.height / g.rows);
    if (slot === state.field) selectedBlankCount = blanks.size;
    tile.onclick = () => selectField(slot);
    tile.oncontextmenu = (event) => event.preventDefault();
    tile.title = `Slide ${Math.floor(slot / 4) + 1}, Field ${nativeNumber(slot)} · ${count} occupied positions in comparison` +
      (reference ? ` · ${blanks.size} blank spots` : "");
    const heading = tile.querySelector(".tile-head");
    heading.firstChild.textContent = "Field " + nativeNumber(slot);
    if (heading.children[1]) heading.children[1].textContent = count + " spots";
  }
  $("slides").querySelectorAll(".slide-label").forEach((label) => {
    label.oncontextmenu = (event) => event.preventDefault();
  });
  $("targetHint").textContent = "Select a field to inspect the overlapping spots.";
  $("targetCount").textContent = targetComparisonSpots.get(state.field)?.size + " occupied positions" +
    (reference ? ` · ${selectedBlankCount} blank spots` : "");
};
const statusBeforeComparison = updateStatus;
updateStatus = () => {
  statusBeforeComparison();
  if (app.compareIds.size) {
    $("undo").disabled = true;
    $("redo").disabled = true;
  }
};
const selectBeforeComparison = selectField;
selectField = (slot) => {
  if (slot !== state.field) hideSpotPopup();
  selectBeforeComparison(slot);
};
const tabBeforeComparison = setTab;
setTab = (tab) => {
  if (tab !== state.tab) hideSpotPopup();
  tabBeforeComparison(tab);
};
canvas.addEventListener("pointermove", (event) => {
  if (pinnedSpot || state.gesture || selection.gesture) return;
  const position = hit(event);
  const members = position && (comparedSpots?.get(position.key) ||
    (!comparedSpots && !fields[state.field].has(position.key) && otherFileSpots.get(position.key)));
  if (members?.length) showSpotPopup(position.key, members, event);
  else hideSpotPopup();
}, true);
canvas.addEventListener("pointerleave", () => { if (!pinnedSpot) hideSpotPopup(); });
for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel", "lostpointercapture", "contextmenu"])
  canvas.addEventListener(type, (event) => {
    if (!app.compareIds.size) return;
    if (type === "contextmenu") event.preventDefault();
    event.stopImmediatePropagation();
    if (type !== "pointerup" || event.button !== 0) return;
    const position = hit(event), members = position && comparedSpots?.get(position.key);
    if (!members?.length) hideSpotPopup();
    else if (members.length === 1 && !comparedBlankSpots.has(position.key)) openFileForEditing(members[0].layer.id, position.key);
    else showSpotPopup(position.key, members, event, true);
  }, true);
window.addEventListener("keydown", (event) => {
  if (event.key === "Escape") hideSpotPopup();
  if (app.compareIds.size && (event.ctrlKey || event.metaKey) && /^[xyzcv]$/i.test(event.key)
      && !event.target.matches("input,textarea,[contenteditable]")) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }
}, true);

// Undo/redo restores the selection associated with a committed source-well move.
for (const [direction, perform] of [["undo", undo], ["redo", redo]]) {
  const run = () => {
    if (app.compareIds.size) return;
    const entry = r3[direction === "undo" ? "history" : "redo"].at(-1);
    if (!entry) return;
    app.experimentRevision++;
    perform();
    const saved = entry[direction === "undo" ? "beforeWells" : "afterWells"];
    if (saved) {
      r3.wellSelection = new Set(saved.wells);
      state.well = saved.active;
      paintWellSelection();
      drawField();
    }
  };
  if (direction === "undo") undo = run;
  else redo = run;
  $(direction).onclick = run;
}

document.querySelector(".field-actions").querySelectorAll(".legend").forEach((element) => element.remove());
document.querySelector(".find-bar .sub")?.remove();
const findBar = document.querySelector(".find-bar");
$("spotSummary").classList.add("sub");
findBar.append($("spotSummary"));
for (const [id, row] of [["fieldOtherFileSpots", findBar], ["targetOtherFileSpots", document.querySelector(".target-bar")]]) {
  row.insertAdjacentHTML("beforeend", `<label class="other-file-toggle" title="Outline spots used by another aligned file where this file has no assignment."><input id="${id}" type="checkbox"> <span aria-hidden="true">□</span> Show other-file spots</label>`);
  $(id).onchange = (event) => {
    u4.showOtherFileSpots = event.target.checked;
    hideSpotPopup();
    drawField();
    renderTarget();
    scheduleRecovery();
  };
}
document.querySelector("#fieldView > .instructions").remove();
$("selectionSummary").hidden = true;
$("selectionStatus").hidden = true;
$("copyTarget").onclick = () => targetCopy($("targetScope").value);
$("cutTarget").onclick = () => targetCopy($("targetScope").value, true);
$("pasteTarget").onclick = () => targetPaste($("targetScope").value);
$("clipboardStatus").hidden = true;
$("targetScope").options[1].textContent = "Selected slide";
$("targetScope").parentElement.lastElementChild.title = "Choose which part of the layout to copy or paste.";
addHelp(document.querySelector(".field-layout .panel-title h2"),
  "Click a well to select it. Shift-click adds wells. Drag from an empty well to select an area, or drag an assigned well or selected group to move its assignments.");
addHelp($("fieldTitle"),
  "Paint assigns the selected wells. Erase removes assignments. Select inspects a spot. Shift-click adds spots to the selection, and dragging a selected group moves it.");
for (const [id, tip] of Object.entries({
  targetTab: "View all slides, change geometry, and copy fields or slides.",
  fieldTab: "Inspect spots and edit source-well assignments for one target field.",
  reviewTab: "Check the active file or compare the experiment with DMSO before export.",
  templatesTab: "Open, save, and share experiment setups.",
})) {
  attachHelp($(id), tip, { tab: true });
}
const checkHeader = $("runChecks").closest(".review-heading");
checkHeader.querySelector("div").remove();
const checkResults = $("findings").closest(".review-panel");
checkResults.querySelector("h3")?.remove();
checkResults.querySelector("p")?.remove();
checkHeader.after(checkResults);
addHelp($("targetZoom"), "Changes the display scale of every slide. Spot geometry stays the same.");
addHelp($("fitTarget"), "Fits the slide fields to the available width.");
addHelp($("runChecks"), "Checks target geometry, source wells, drop entries, and equal dispense volumes within each target field.");
addHelp($("runExperimentChecks"), "Checks geometry, dispensing mode, and equal volumes within each target field. Compares additional and lost positions with DMSO.");
$("openField").textContent = "Open field →";
$("fieldTab").textContent = "Field";
refresh();

// Keyboard and touch users can inspect comparison spots without mouse hover.
canvas.tabIndex = 0;
let keyboardSpot = null;
canvas.addEventListener("keydown", (event) => {
  if (!app.compareIds.size || !comparedSpots?.size ||
    !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Enter", " "].includes(event.key)) return;
  event.preventDefault();
  const keys = [...comparedSpots.keys()].sort((a, b) => {
    const [ar, ac] = keyParts(a), [br, bc] = keyParts(b);
    return ar - br || ac - bc;
  });
  if (event.key === "Enter" || event.key === " ") {
    const key = keys.includes(keyboardSpot) ? keyboardSpot : keys[0];
    const members = comparedSpots.get(key);
    if (members.length === 1 && !comparedBlankSpots.has(key)) openFileForEditing(members[0].layer.id, key);
    else {
      const rect = canvas.getBoundingClientRect();
      showSpotPopup(key, members, { clientX: Math.max(0, rect.left + 35), clientY: Math.max(0, rect.top + 20) }, true);
    }
  } else {
    const offset = ["ArrowLeft", "ArrowUp"].includes(event.key) ? -1 : 1;
    const index = keys.indexOf(keyboardSpot);
    keyboardSpot = keys[index < 0 ? 0 : (index + offset + keys.length) % keys.length];
    const rect = canvas.getBoundingClientRect();
    showSpotPopup(keyboardSpot, comparedSpots.get(keyboardSpot),
      { clientX: Math.max(0, rect.left + 35), clientY: Math.max(0, rect.top + 20) });
  }
});
