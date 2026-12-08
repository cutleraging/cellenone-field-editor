/* Instrument format boundary. Native first index uses Pattern X; second uses Pattern Y.
   Source bytes and untouched headers are retained independently of the editor view. */
const FldFormat = ((legacy) => {
  const clone = (x) => structuredClone(x);
  const sized = (value, limit) => Number.isInteger(value) && value > 0 && value <= limit;
  const validDimensions = (g) =>
    sized(g.fieldsX, 4) && sized(g.fieldsY, 4) && sized(g.rows, 500) && sized(g.cols, 500);
  // The native header uses decimal notation, including for values below 1e-6.
  function decimal(value) {
    const [significand, exponent] = String(value).split("e");
    if (exponent === undefined) return significand;
    const negative = significand.startsWith("-");
    const [whole, fraction = ""] = significand.replace("-", "").split(".");
    const digits = whole + fraction;
    const point = whole.length + Number(exponent);
    const magnitude = point <= 0 ? "0." + "0".repeat(-point) + digits
      : point >= digits.length ? digits + "0".repeat(point - digits.length)
      : digits.slice(0, point) + "." + digits.slice(point);
    return (negative ? "-" : "") + magnitude;
  }
  const dataSignature = (d) =>
    JSON.stringify({
      geometry: d.geometry,
      mode: d.mode,
      fields: d.fields.map((f) => ({
        marker: f.marker,
        spots: Object.entries(f.spots).sort(([a], [b]) => a.localeCompare(b)),
      })),
    });
  function parse(input, name = "field.fld") {
    const raw =
      typeof input === "string"
        ? input
        : legacy.bytesToLatin1(new Uint8Array(input));
    const old = legacy.parse(raw),
      h = old.header;
    if (!sized(h.patternX, 500) || !sized(h.patternY, 500))
      throw Error("Pattern dimensions must be between 1 and 500 spots per axis.");
    if (
      !sized(h.fieldsX, 4) ||
      !sized(h.fieldsY, 4) ||
      old.fields.length !== h.fieldsX * h.fieldsY
    )
      throw Error(
        "The target must contain up to four fields per slide and four slides, matching its header.",
      );
    const doc = {
      name,
      mode: /True\s*Field Data:/i.test(old.headerLines.at(-1))
        ? "volume"
        : "drops",
      geometry: {
        fieldsX: h.fieldsX,
        fieldsY: h.fieldsY,
        rows: h.patternX,
        cols: h.patternY,
        pitchFirst: h.dotPitchX,
        pitchSecond: h.dotPitchY,
        startLeft: h.startLeft,
        startUp: h.startUp,
        gapsX: clone(h.fieldGapX),
        gapsY: clone(h.fieldGapY),
      },
      fields: old.fields.map((f) => ({
        index: f.index,
        marker: f.marker,
        spots: {},
      })),
      source: {
        raw,
        headerLines: old.headerLines,
        trailerLines: old.trailerLines,
        eol: old.eol,
        extras: old.fields.map((f) => f.extra),
        fieldsX: h.fieldsX,
        markers: old.fields.map((f) => f.marker),
      },
    };
    for (const [index, field] of old.fields.entries()) {
      const seen = new Set();
      for (const [key, wellList, valueList] of field.records) {
        if (seen.has(key)) throw Error(`Repeated target position in field ${index + 1}: ${key}.`);
        seen.add(key);
        const split = (list) => list.trim().replace(/,$/, "").split(",").map((value) => value.trim());
        const wells = wellList.trim() ? split(wellList) : [];
        const values = valueList.trim() ? split(valueList) : [];
        if (wells.length !== values.length || wells.some((well) => !well) || values.some((value) => !value))
          throw Error(`Invalid source-well or dispensing-value list in field ${index + 1}: ${key}.`);
        if (wells.length) doc.fields[index].spots[key] =
          wells.map((well, i) => ({ well, value: values[i] }));
      }
    }
    const errors = geometryIssues(doc.geometry);
    if (errors.length) throw Error(errors.join(" "));
    doc.source.signature = dataSignature(doc);
    return doc;
  }
  function geometryIssues(g) {
    const issues = [];
    if (!validDimensions(g)) issues.push("Invalid geometry dimensions.");
    if (
      ![g.pitchFirst, g.pitchSecond].every(
        (n) => Number.isFinite(n) && n > 0,
      ) ||
      ![g.startLeft, g.startUp].every(Number.isFinite)
    )
      issues.push("Start positions and positive spot pitches are required.");
    for (const [list, n, label] of [
      [g.gapsX, g.fieldsX, "X"],
      [g.gapsY, g.fieldsY, "Y"],
    ])
      if (
        !Array.isArray(list) ||
        list.length < n ||
        !list.every((n) => Number.isFinite(n) && n >= 0)
      )
        issues.push(label + " field gaps are missing or invalid.");
    return issues;
  }
  function hasUnverifiedMultipleLinks(mode, links) {
    // Native drop-mode files repeat the same well with one entry per drop.
    return links.length > 1 && (mode === "volume" || links.some((link) => link.well !== links[0].well));
  }
  function validate(doc) {
    const g = doc.geometry;
    const issues = geometryIssues(g);
    if (doc.fields.length !== g.fieldsX * g.fieldsY)
      issues.push("Field count disagrees with geometry.");
    doc.fields.forEach((f, fi) =>
      Object.entries(f.spots).forEach(([key, links]) => {
        const m = key.match(/^(\d+)\/(\d+)$/);
        if (!m || +m[1] < 1 || +m[2] < 1 || +m[1] > g.rows || +m[2] > g.cols)
          issues.push(`Field ${fi + 1}: position ${key} is outside the field.`);
        if (hasUnverifiedMultipleLinks(doc.mode, links))
          issues.push(
            `Field ${fi + 1}, ${key}: multi-source .fld encoding has not been verified in cellenONE.`,
          );
        if (!links.length) issues.push(`Empty assignment at ${key}.`);
        for (const a of links) {
          if (!/^\d+[A-P](?:[1-9]|1\d|2[0-4])$/.test(a.well))
            issues.push("Invalid source well " + a.well);
          const n = Number(a.value);
          if (
            !Number.isFinite(n) ||
            n <= 0 ||
            (doc.mode === "drops" && !Number.isInteger(n))
          )
            issues.push(
              `Invalid ${doc.mode === "drops" ? "drop count" : "stored volume"} at ${key}.`,
            );
        }
      }),
    );
    return issues;
  }
  function header(doc) {
    const g = doc.geometry;
    let section = "";
    return doc.source.headerLines.map((raw) => {
      const t = raw.trim();
      if (/^Field\(s\):/i.test(t)) section = "fields";
      else if (/^Pattern Size:/i.test(t)) section = "pattern";
      else if (/^Dot Pitch:/i.test(t)) section = "pitch";
      else if (/^Start Point/i.test(t)) section = "start";
      const m = t.match(/^([XY])\s*=/i);
      if (m) {
        const first = m[1].toUpperCase() === "X",
          n =
            section === "fields"
              ? first
                ? g.fieldsX
                : g.fieldsY
              : section === "pattern"
                ? first
                  ? g.rows
                  : g.cols
                : section === "pitch"
                  ? first
                    ? g.pitchFirst
                    : g.pitchSecond
                  : null;
        if (n != null) return raw.replace(/(=\s*)[-+\d.]+/, (_, prefix) => prefix + decimal(n));
      }
      if (/^(?:(?:True|False)\s*)?Field Data:/i.test(t))
        return raw.replace(/(?:True|False)?(?=\s*Field Data:)/i, doc.mode === "volume" ? "True" : "False");
      if (/^Left\s*:/i.test(t))
        return raw.replace(/(:\s*)[-+\d.]+/, (_, prefix) => prefix + decimal(g.startLeft));
      if (/^Up\s*:/i.test(t))
        return raw.replace(/(:\s*)[-+\d.]+/, (_, prefix) => prefix + decimal(g.startUp));
      if (/^X Field Gap:/i.test(t))
        return raw.replace(/:.*/, ":" + g.gapsX.map(decimal).join("/") + "/");
      if (/^Y Field Gap:/i.test(t))
        return raw.replace(/:.*/, ":" + g.gapsY.map(decimal).join("/") + "/");
      return raw;
    });
  }
  function serialize(doc, options = {}) {
    const g = doc.geometry;
    if (!validDimensions(g)) throw Error("Invalid geometry dimensions.");
    const issues = validate(doc);
    if (issues.length && !options.allowWarnings) throw Error(issues.join("\n"));
    if (dataSignature(doc) === doc.source.signature) return doc.source.raw;

    const out = header(doc);
    const sourceWidth = doc.source.fieldsX ?? legacy.parse(doc.source.raw).header.fieldsX;
    for (const [index, field] of doc.fields.entries()) {
      out.push(field.marker);
      const write = (key) => {
        const assignments = field.spots[key];
        out.push(assignments?.length
          ? key + "\t" + assignments.map((a) => a.well).join(",") +
            ",\t" + assignments.map((a) => a.value).join(",") + ","
          : key + "\t\t");
      };
      for (let row = 1; row <= g.rows; row++)
        for (let col = 1; col <= g.cols; col++) write(row + "/" + col);
      for (const key of Object.keys(field.spots)) {
        const [row, col] = key.split("/").map(Number);
        if (!(row >= 1 && row <= g.rows && col >= 1 && col <= g.cols)) write(key);
      }
      const slide = Math.floor(index / g.fieldsX), column = index % g.fieldsX;
      if (column < sourceWidth) out.push(...(doc.source.extras[slide * sourceWidth + column] || []));
      out.push("");
    }
    out.push(...doc.source.trailerLines);
    return out.join(doc.source.eol);
  }
  function verify(doc, options = {}) {
    const text = serialize(doc, options);
    const bytes = legacy.latin1ToBytes(text);
    const read = parse(bytes, doc.name);
    if (dataSignature(read) !== dataSignature(doc))
      throw Error("Export read-back differs from intended geometry or assignments.");
    return { text, bytes };
  }
  function aligned(a, b) {
    const x = a.geometry, y = b.geometry;
    return ["fieldsX", "fieldsY", "rows", "cols", "pitchFirst", "pitchSecond", "startLeft", "startUp"]
      .every((key) => x[key] === y[key]) &&
      ["gapsX", "gapsY"].every((key) => Array.isArray(x[key]) &&
        x[key].length === y[key]?.length && x[key].every((value, i) => value === y[key][i]));
  }
  return {
    parse,
    serialize,
    verify,
    validate,
    hasUnverifiedMultipleLinks,
    aligned,
    geometryIssues,
    dataSignature,
    bytes: legacy.latin1ToBytes,
  };
})(typeof FldCore !== "undefined" ? FldCore : require("./legacy-format.js"));
if (typeof module !== "undefined") module.exports = FldFormat;
