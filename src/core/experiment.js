const FieldExperiment = (() => {
  const format = typeof FldFormat === "undefined" ? require("./format.js") : FldFormat;
  const roles = {
    dmso: "DMSO reference",
    moat: "DMSO moat",
    cells: "Cell dispense",
    reagent: "Reagent",
    pickup: "Pickup",
  };
  const geometryLabels = {
    fieldsX: "Fields per slide", fieldsY: "Slides", rows: "Pattern X",
    cols: "Pattern Y", pitchFirst: "X spot pitch", pitchSecond: "Y spot pitch",
    startLeft: "Left start", startUp: "Up start", gapsX: "X gaps", gapsY: "Y gaps",
  };
  function roleFor({ name, mode }) {
    if (/dmso/i.test(name) && /moat/i.test(name)) return "moat";
    if (/pickup|pick[ _-]+up/i.test(name)) return "pickup";
    if (/cell/i.test(name)) return "cells";
    if (/dmso/i.test(name)) return "dmso";
    return mode === "drops" ? "cells" : "reagent";
  }
  function differences(reference, doc) {
    return Object.entries(geometryLabels).flatMap(([key, label]) => {
      const value = doc.geometry[key], expected = reference.geometry[key];
      return JSON.stringify(value) === JSON.stringify(expected)
        ? [] : [`${label} ${value} vs ${expected}`];
    });
  }
  function positions(field) {
    return Object.keys(field?.spots || {});
  }
  function modeIssues(doc, role) {
    const issues = [];
    if (role === "cells" && doc.mode !== "drops")
      issues.push({ message: "Cell dispense files must use drop counts." });
    if (doc.mode === "drops") for (const [i, field] of doc.fields.entries()) {
      const keys = positions(field).filter((key) =>
        field.spots[key].some((link) => Number(link.value) !== 1));
      if (keys.length) issues.push({
        field: i + 1, keys,
        message: `Field ${i + 1} has ${keys.length} positions with a dispense value other than one drop. Multiple drops use separate one-drop entries.`,
      });
    }
    return issues;
  }
  function volumeIssues(doc) {
    if (doc.mode !== "volume") return [];
    const issues = [];
    for (const [index, field] of doc.fields.entries()) {
      const amounts = new Set(), keys = [];
      for (const [key, assignments] of Object.entries(field.spots)) {
        let hasValidVolume = false;
        for (const { value } of assignments) {
          const amount = Number(value);
          if (!Number.isFinite(amount) || amount <= 0) continue;
          amounts.add(amount);
          hasValidVolume = true;
        }
        if (hasValidVolume) keys.push(key);
      }
      if (amounts.size < 2) continue;
      const sorted = [...amounts].sort((a, b) => a - b);
      const detail = sorted.length <= 5
        ? sorted.join(", ") + " pL"
        : `${sorted.length} values from ${sorted[0]} to ${sorted.at(-1)} pL`;
      issues.push({
        field: index + 1, keys,
        message: `Field ${index + 1} has unequal dispense volumes (${detail}). All dispenses within this field should use the same volume.`,
      });
    }
    return issues;
  }
  function review(layers, referenceId) {
    const eligible = layers.filter((l) => l.role !== "moat");
    const reference = eligible.find((l) => l.id === referenceId);
    const geometryReference = reference || eligible[0];
    return { geometryReference, steps: layers.map((layer) => {
      const { id, doc, role } = layer;
      const geometry = geometryReference && role !== "moat"
        ? differences(geometryReference.doc, doc) : [];
      const issues = [...modeIssues(doc, role), ...volumeIssues(doc), ...format.validate(doc).map((message) => ({ message }))];
      const compare = reference && id !== reference.id &&
        ["cells", "reagent", "dmso"].includes(role) && !geometry.length;
      const maps = doc.fields.map((field, i) => {
        const assigned = positions(field);
        if (!compare) return { occupied: assigned, additional: [], lost: [] };
        const footprint = reference.doc.fields[i].spots;
        return {
          occupied: assigned.filter((key) => footprint[key]),
          additional: assigned.filter((key) => !footprint[key]),
          lost: Object.keys(footprint).filter((key) => !field.spots[key]),
        };
      });
      return { ...layer, geometry, issues, maps, compared: !!compare };
    }) };
  }
  return { roles, roleFor, differences, modeIssues, volumeIssues, review };
})();
if (typeof module !== "undefined") module.exports = FieldExperiment;
