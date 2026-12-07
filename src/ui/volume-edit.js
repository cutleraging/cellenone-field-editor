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
    <label>Volume per dispense (pL)
      <input id="volumeEditValue" type="number" min="0" step="any" required autofocus>
    </label>
    <p id="volumeEditError" role="alert" hidden></p>
    <div class="row">
      <button id="cancelVolumeEdit" type="button">Cancel</button>
      <button id="applyVolumeEdit" class="primary" type="submit">Apply volume</button>
    </div>
  </form>
</dialog>`);

let volumeEdit;
function matchesVolumeSelection(wells, link) {
  return !wells || wells.has(link.well);
}

function updateVolumeEditPreview() {
  const { field, keys, wells } = volumeEdit;
  const allFields = wells && $("volumeEditScope").value === "file";
  const slots = allFields ? fields.keys() : [field];
  const targets = [];
  let count = 0;
  for (const slot of slots) {
    const positions = keys ?? fields[slot].keys();
    for (const key of positions) {
      const assignments = links(fields[slot].get(key));
      const matching = assignments.filter((link) => matchesVolumeSelection(wells, link));
      if (!matching.length) continue;
      count += matching.length;
      targets.push({ slot, key, assignments });
    }
  }
  volumeEdit.targets = targets;
  $("volumeEditSummary").textContent = count
    ? `${count.toLocaleString()} dispense link${count === 1 ? "" : "s"} at ${targets.length.toLocaleString()} spot${targets.length === 1 ? "" : "s"}. The amount applies to each matching link.`
    : "This selection has no dispense links in the chosen scope.";
  $("applyVolumeEdit").disabled = !count;
  $("volumeEditError").hidden = true;
}

function openVolumeEditor({ keys, wells }) {
  if (app.compareIds.size) return;
  if (productionMode !== "volume") {
    toast("Set Dispensing mode to Volume (pL) in Field before changing volume.");
    return;
  }
  volumeEdit = { keys, wells, field: state.field, layerId: app.activeId, revision: r3.revision };
  $("volumeEditTitle").textContent = wells ? "Set volume for selected wells" : "Set volume for selected spots";
  $("volumeEditScopeLabel").hidden = !wells;
  $("volumeEditScope").value = wells ? "file" : "field";
  const input = $("volumeEditValue");
  input.value = "";
  input.setCustomValidity("");
  updateVolumeEditPreview();
  $("volumeEditDialog").showModal();
}

$("volumeEditScope").onchange = updateVolumeEditPreview;
$("volumeEditValue").oninput = (event) => {
  event.target.setCustomValidity("");
  $("volumeEditError").hidden = true;
};
$("cancelVolumeEdit").onclick = () => $("volumeEditDialog").close();
$("volumeEditForm").onsubmit = (event) => {
  event.preventDefault();
  const input = $("volumeEditValue");
  if (!Number.isFinite(Number(input.value)) || !(Number(input.value) > 0)) {
    input.setCustomValidity("Enter a volume greater than zero (pL).");
    input.reportValidity();
    return;
  }
  const { layerId, revision, targets, wells } = volumeEdit;
  if (app.compareIds.size || productionMode !== "volume" || layerId !== app.activeId || revision !== r3.revision) {
    $("volumeEditDialog").close();
    toast("The layout changed. Select the wells or spots again to set their volume.");
    return;
  }
  const changesVolume = (link) => matchesVolumeSelection(wells, link) && Number(link.value) !== Number(input.value);
  const changes = targets.filter(({ assignments }) => assignments.some(changesVolume));
  const protectedCount = changes.filter(({ slot, key }) => r3.protected.has(slot + ":" + key)).length;
  if (protectedCount) {
    $("volumeEditError").textContent = `${protectedCount.toLocaleString()} selected spot${protectedCount === 1 ? " is" : "s are"} protected. Unprotect them before changing the volume.`;
    $("volumeEditError").hidden = false;
    return;
  }
  const value = input.value;
  $("volumeEditDialog").close();
  if (!changes.length) return;
  change(wells ? "Set volume for selected wells" : "Set volume for selected spots", () => {
    for (const { slot, key, assignments } of changes)
      fields[slot].set(key, pack(assignments.map((link) => changesVolume(link) ? { ...link, value } : link)));
  });
};
