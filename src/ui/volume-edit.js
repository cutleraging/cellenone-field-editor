document.body.insertAdjacentHTML("beforeend", `
<dialog id="volumeEditDialog" aria-labelledby="volumeEditTitle" aria-describedby="volumeEditSummary">
  <form id="volumeEditForm">
    <h2 id="volumeEditTitle">Set dispense volume</h2>
    <label id="volumeEditScopeLabel">Scope
      <select id="volumeEditScope">
        <option value="file">All target fields in this file</option>
        <option value="field">Current target field</option>
      </select>
    </label>
    <p id="volumeEditSummary" role="status"></p>
    <label><span id="volumeEditValueLabel">Volume per dispense (pL)</span>
      <input id="volumeEditValue" type="number" min="0" step="any" required autofocus>
    </label>
    <p id="volumeEditError" role="alert" hidden></p>
    <div class="row">
      <button id="cancelVolumeEdit" type="button">Cancel</button>
      <button id="applyVolumeEdit" class="primary" type="submit">Apply volume</button>
    </div>
  </form>
</dialog>`);

let dispenseEdit;
function matchesDispenseSelection(wells, link) {
  return !wells || wells.has(link.well);
}

function updateDispenseEditPreview() {
  const { field, keys, wells, mode } = dispenseEdit;
  const allFields = wells && $("volumeEditScope").value === "file";
  const slots = allFields ? fields.keys() : [field];
  const targets = [];
  let count = 0;
  for (const slot of slots) {
    const positions = keys ?? fields[slot].keys();
    for (const key of positions) {
      const assignments = links(fields[slot].get(key));
      const matching = assignments.filter((link) => matchesDispenseSelection(wells, link));
      if (!matching.length) continue;
      count += matching.length;
      targets.push({ slot, key, assignments });
    }
  }
  dispenseEdit.targets = targets;
  $("volumeEditSummary").textContent = count
    ? mode === "drops"
      ? `Set the number of drops per matching source well at each of ${targets.length.toLocaleString()} selected spot${targets.length === 1 ? "" : "s"}.`
      : `${count.toLocaleString()} dispense link${count === 1 ? "" : "s"} at ${targets.length.toLocaleString()} spot${targets.length === 1 ? "" : "s"}. The amount applies to each matching link.`
    : "This selection has no dispense links in the chosen scope.";
  $("applyVolumeEdit").disabled = !count;
  $("volumeEditError").hidden = true;
}

function openDispenseEditor({ keys, wells }) {
  if (app.compareIds.size) return;
  const drops = productionMode === "drops", selection = wells ? "wells" : "spots";
  dispenseEdit = { keys, wells, mode: productionMode, field: state.field, layerId: app.activeId, revision: r3.revision };
  $("volumeEditTitle").textContent = `Set ${drops ? "drop count" : "volume"} for selected ${selection}`;
  $("volumeEditValueLabel").textContent = drops ? "Drops per source well" : "Volume per dispense (pL)";
  $("applyVolumeEdit").textContent = drops ? "Apply drop count" : "Apply volume";
  $("volumeEditScopeLabel").hidden = !wells;
  $("volumeEditScope").value = wells ? "file" : "field";
  const input = $("volumeEditValue");
  input.min = drops ? "1" : "0";
  input.step = drops ? "1" : "any";
  if (drops) input.max = String(maxDropsPerWell);
  else input.removeAttribute("max");
  input.value = "";
  input.setCustomValidity("");
  updateDispenseEditPreview();
  $("volumeEditDialog").showModal();
}

function setDropsPerWell(assignments, wells, amount) {
  const counts = new Map(), changedWells = new Set();
  for (const link of assignments) {
    if (!matchesDispenseSelection(wells, link)) continue;
    counts.set(link.well, (counts.get(link.well) || 0) + 1);
    if (Number(link.value) !== 1) changedWells.add(link.well);
  }
  for (const [well, count] of counts)
    if (count !== Number(amount)) changedWells.add(well);
  if (!changedWells.size) return assignments;
  const replaced = new Set();
  return assignments.flatMap((link) => {
    if (!changedWells.has(link.well)) return [link];
    if (replaced.has(link.well)) return [];
    replaced.add(link.well);
    return dispenseLinks(link.well, amount);
  });
}

$("volumeEditScope").onchange = updateDispenseEditPreview;
$("volumeEditValue").oninput = (event) => {
  event.target.setCustomValidity("");
  $("volumeEditError").hidden = true;
};
$("cancelVolumeEdit").onclick = () => $("volumeEditDialog").close();
$("volumeEditForm").onsubmit = (event) => {
  event.preventDefault();
  const input = $("volumeEditValue");
  if (!Number.isFinite(Number(input.value)) || !(Number(input.value) > 0)) {
    input.setCustomValidity(dispenseInputMessage());
    input.reportValidity();
    return;
  }
  const { layerId, revision, targets, wells, mode } = dispenseEdit;
  if (app.compareIds.size || productionMode !== mode || layerId !== app.activeId || revision !== r3.revision) {
    $("volumeEditDialog").close();
    toast("The layout changed. Select the wells or spots again.");
    return;
  }
  const value = input.value;
  const changesVolume = (link) => matchesDispenseSelection(wells, link) && Number(link.value) !== Number(value);
  const changes = targets.flatMap(({ slot, key, assignments }) => {
    const updated = mode === "drops" ? setDropsPerWell(assignments, wells, value)
      : assignments.map((link) => changesVolume(link) ? { ...link, value } : link);
    return same(assignments, updated) ? [] : [{ slot, key, updated }];
  });
  const protectedCount = changes.filter(({ slot, key }) => r3.protected.has(slot + ":" + key)).length;
  if (protectedCount) {
    $("volumeEditError").textContent = `${protectedCount.toLocaleString()} selected spot${protectedCount === 1 ? " is" : "s are"} protected. Unprotect the positions before editing them.`;
    $("volumeEditError").hidden = false;
    return;
  }
  $("volumeEditDialog").close();
  if (!changes.length) return;
  change($("volumeEditTitle").textContent, () => {
    for (const { slot, key, updated } of changes)
      fields[slot].set(key, pack(updated));
  });
};
