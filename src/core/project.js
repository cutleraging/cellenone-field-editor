const FieldProject = (() => {
  const format =
    typeof FldFormat !== "undefined" ? FldFormat : require("./format.js");
  function toSlots(doc) {
    const fields = Array.from({ length: 16 }, () => new Map());
    doc.fields.forEach((f, i) => {
      const slot =
        Math.floor(i / doc.geometry.fieldsX) * 4 + (i % doc.geometry.fieldsX);
      fields[slot] = new Map(
        Object.entries(f.spots).map(([k, a]) => [
          k,
          {
            ...a[0],
            ...(a.length > 1 ? { extra: structuredClone(a.slice(1)) } : {}),
          },
        ]),
      );
    });
    return fields;
  }
  function links(s) {
    return [{ well: s.well, value: s.value }, ...(s.extra || [])];
  }
  function fromSlots(base, slots, geometry) {
    const d = { ...base, geometry: structuredClone(geometry), fields: [] };
    const reshaped = geometry.fieldsX !== base.geometry.fieldsX || geometry.fieldsY !== base.geometry.fieldsY;
    const sourceWidth = base.source.fieldsX ?? base.geometry.fieldsX;
    for (let r = 0; r < geometry.fieldsY; r++)
      for (let c = 0; c < geometry.fieldsX; c++) {
        const i = r * geometry.fieldsX + c;
        const marker = reshaped && base.source.markers
          ? (c < sourceWidth ? base.source.markers[r * sourceWidth + c] : null)
          : base.fields[i]?.marker;
        d.fields.push({
          index: reshaped ? i : base.fields[i]?.index ?? i,
          marker: reshaped && marker
            ? marker.replace(/^(\s*\[)\d+/, (_, prefix) => prefix + i)
            : marker ?? `[${i}, 0, 0]`,
          spots: Object.fromEntries(
            [...slots[r * 4 + c]].map(([k, s]) => [k, links(s)]),
          ),
        });
      }
    return d;
  }
  function mergeCompatibilityIssue(base, overlay) {
    if (base.mode !== overlay.mode)
      return "Drop-count and stored-volume files cannot be merged.";
    if (!format.aligned(base, overlay)) return "Layer geometry differs.";
    return "";
  }
  function merge(base, others) {
    const out = structuredClone(base),
      conflicts = [];
    for (const { doc } of others) {
      const issue = mergeCompatibilityIssue(base, doc);
      if (issue) throw Error(`Merge blocked: ${doc.name}. ${issue}`);
      for (const [i, f] of doc.fields.entries()) {
        const target = out.fields[i];
        for (const [key, assignments] of Object.entries(f.spots)) {
          if (target.spots[key]) conflicts.push({ field: i + 1, key });
          else target.spots[key] = structuredClone(assignments);
        }
      }
    }
    return { doc: out, conflicts };
  }
  const modes = new Set(["drops", "volume"]);
  const scopeOptions = new Set(["all", "selected"]);
  const coordinate = /^\d+\/\d+$/;
  const numberInRange = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
  const validLink = (link) => typeof link?.well === "string" && typeof link.value === "string";
  function validSlots(slots) {
    return Array.isArray(slots) && slots.length === 16 && slots.every((field) => {
      if (!Array.isArray(field)) return false;
      const seen = new Set();
      return field.every((entry) => {
        if (!Array.isArray(entry)) return false;
        const [key, spot] = entry;
        if (typeof key !== "string" || !coordinate.test(key) || seen.has(key) || !validLink(spot) ||
          (spot.extra !== undefined && (!Array.isArray(spot.extra) || !spot.extra.every(validLink)))) return false;
        seen.add(key);
        return true;
      });
    });
  }
  const validProtectedPosition = (key) => {
    if (typeof key !== "string") return false;
    const match = key.match(/^(\d+):(\d+\/\d+)$/);
    return match && numberInRange(+match[1], 0, 15);
  };
  const validGaps = (gaps, count) => Array.isArray(gaps) && gaps.length >= count &&
    gaps.every((gap) => Number.isFinite(gap) && gap >= 0);

  function validateSnapshot(snapshot, layerIds, label) {
    const geometry = snapshot?.geometry;
    if (!validSlots(snapshot?.fields) || !geometry ||
      !numberInRange(geometry.fieldCount, 1, 4) || !numberInRange(geometry.slideCount, 1, 4) ||
      !numberInRange(geometry.rows, 1, 500) || !numberInRange(geometry.cols, 1, 500) ||
      ![geometry.startX, geometry.startY].every(Number.isFinite) ||
      ![geometry.pitchX, geometry.pitchY].every((n) => Number.isFinite(n) && n > 0) ||
      ![geometry.gapX, geometry.gapY].every((n) => Number.isFinite(n) && n >= 0) ||
      Object.keys(geometry).some((key) => !["fieldCount", "slideCount", "rows", "cols", "startX",
        "startY", "pitchX", "pitchY", "gapX", "gapY"].includes(key)) ||
      ![96, 384].includes(snapshot.plate) ||
      (snapshot.layerId != null && !layerIds.has(snapshot.layerId)) ||
      (snapshot.mode != null && !modes.has(snapshot.mode)) ||
      (snapshot.exportSelection != null && !scopeOptions.has(snapshot.exportSelection)) ||
      (snapshot.protected != null && (!Array.isArray(snapshot.protected) ||
        !snapshot.protected.every(validProtectedPosition))) ||
      (snapshot.bulk != null && (!Array.isArray(snapshot.bulk) ||
        snapshot.bulk.some((slot) => !numberInRange(slot, 0, 15)))))
      throw Error("Invalid " + label + " layout.");
    if (snapshot.nativeGaps != null && (!Array.isArray(snapshot.nativeGaps) || snapshot.nativeGaps.length !== 2 ||
      snapshot.nativeGaps.some((list, axis) => {
        if (typeof list !== "string") return true;
        const values = list.split(/[\s/,]+/).filter(Boolean).map(Number);
        return values.length > 0 && !validGaps(values, axis ? geometry.slideCount : geometry.fieldCount);
      })))
      throw Error("Invalid " + label + " native gaps.");
  }

  function prepareSavedSession(project) {
    const production = project?.usability?.production;
    if (!Array.isArray(production?.layers) || !production.layers.length)
      throw Error("Not a production editor project.");
    const layerIds = new Set();
    for (const layer of production.layers) {
      if (typeof layer?.id !== "string" || !layer.id || layerIds.has(layer.id) ||
        typeof layer.name !== "string" || !layer.name)
        throw Error("Invalid or duplicate file in saved session.");
      layerIds.add(layer.id);
    }
    if (!layerIds.has(production.activeId)) throw Error("Missing active file.");
    if (production.exportSelection != null && !scopeOptions.has(production.exportSelection))
      throw Error("Invalid export selection.");
    validateSnapshot(project.state, layerIds, "active");
    if (project.state.layerId != null && project.state.layerId !== production.activeId)
      throw Error("The active layout does not match the active file.");
    for (const layer of production.layers) {
      const doc = layer.document, g = doc?.geometry;
      if (!g || !numberInRange(g.fieldsX, 1, 4) || !numberInRange(g.fieldsY, 1, 4) ||
        !numberInRange(g.rows, 1, 500) || !numberInRange(g.cols, 1, 500) ||
        ![g.startLeft, g.startUp].every(Number.isFinite) ||
        ![g.pitchFirst, g.pitchSecond].every((n) => Number.isFinite(n) && n > 0) ||
        !validGaps(g.gapsX, g.fieldsX) || !validGaps(g.gapsY, g.fieldsY) ||
        !modes.has(doc.mode) || typeof doc.source?.raw !== "string" ||
        !Array.isArray(doc.fields) || doc.fields.length !== g.fieldsX * g.fieldsY ||
        !doc.fields.every((f) => typeof f?.marker === "string" &&
          /^\s*\[\d+,\s*-?\d+,\s*-?\d+\]\s*$/.test(f.marker) &&
          f.spots && typeof f.spots === "object" && !Array.isArray(f.spots) &&
          Object.entries(f.spots).every(([key, assignments]) => coordinate.test(key) &&
            Array.isArray(assignments) && assignments.length && assignments.every(validLink))))
        throw Error("Invalid native layout for " + layer.name + ".");
      // Recover immutable headers and the original signature from the original bytes.
      doc.source = format.parse(doc.source.raw, layer.name).source;
      for (const snapshot of [layer.viewState, layer.originalState, layer.comparison])
        if (snapshot) validateSnapshot(snapshot, layerIds, layer.name);
    }
    if (project.baseline) validateSnapshot(project.baseline, layerIds, "checkpoint");
    for (const history of [project.history, project.redo]) {
      if (history == null) continue;
      if (!Array.isArray(history)) throw Error("Invalid edit history.");
      for (const entry of history) {
        if (typeof entry?.name !== "string") throw Error("Invalid edit history entry.");
        validateSnapshot(entry.before, layerIds, "history");
        validateSnapshot(entry.after, layerIds, "history");
        for (const selection of [entry.beforeWells, entry.afterWells])
          if (selection != null && (!Array.isArray(selection.wells) ||
            selection.wells.some((well) => typeof well !== "string") || typeof selection.active !== "string"))
            throw Error("Invalid history source-well selection.");
      }
    }
    if (project.actions != null && (!Array.isArray(project.actions) ||
      project.actions.some((action) => typeof action?.name !== "string" || typeof action.time !== "string")))
      throw Error("Invalid action history.");
    return project;
  }

  return { toSlots, fromSlots, mergeCompatibilityIssue, merge, prepareSavedSession };
})();
if (typeof module !== "undefined") module.exports = FieldProject;
