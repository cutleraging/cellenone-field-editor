const FldCore = (() => {
  const SPOT_RE = /^(\d+\/\d+)\t([^\t]*)\t([^\t]*)$/;
  const MARKER_RE = /^\[(\d+),\s*(-?\d+),\s*(-?\d+)\]$/;

  function bytesToLatin1(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return s;
  }
  function latin1ToBytes(str) {
    const out = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) {
      const byte = str.charCodeAt(i);
      if (byte > 255) throw Error("Native .fld files require Latin-1 text.");
      out[i] = byte;
    }
    return out;
  }

  // Parse a .fld text (already decoded as latin-1). Returns a document object.
  function parse(text) {
    const eol = text.match(/\r\n|\n|\r/)?.[0] || "\n";
    const lines = text.split(/\r\n|\n|\r/);
    const dataIdx = lines.findIndex((line) => /^(?:(?:True|False)\s*)?Field Data:\s*$/i.test(line.trim()));
    if (dataIdx < 0)
      throw new Error(
        "No native Field Data marker found; not a cellenONE .fld?",
      );
    const headerLines = lines.slice(0, dataIdx + 1);
    const header = parseHeader(headerLines);

    const fields = [];
    let cur = null;
    let i = dataIdx + 1;
    for (; i < lines.length; i++) {
      const raw = lines[i];
      const t = raw.trim();
      const mk = t.match(MARKER_RE);
      if (mk) {
        cur = {
          index: Number(mk[1]),
          marker: raw,
          records: [],
          extra: [],
        };
        fields.push(cur);
        continue;
      }
      if (cur && /^\d+\/\d+/.test(t)) {
        const spot = raw.match(SPOT_RE);
        if (!spot) throw Error("Invalid spot line in field " + (fields.length) + ": " + raw);
        cur.records.push(spot.slice(1));
        continue;
      }
      if (t === "") {
        // a blank line closes a field block; the trailer starts if no marker follows
        const next = lines[i + 1];
        if (next !== undefined && MARKER_RE.test(next.trim())) {
          cur = null;
          continue;
        }
        if (cur) i++; // consume the blank line that closes the last block (serialize re-emits it)
        break;
      }
      if (cur) {
        cur.extra.push(raw);
        continue;
      }
      break;
    }
    const trailerLines = lines.slice(i);
    return { eol, headerLines, header, fields, trailerLines };
  }

  function parseHeader(lines) {
    const h = {
      fieldsX: 1,
      fieldsY: 1,
      patternX: 0,
      patternY: 0,
      dotPitchX: 0,
      dotPitchY: 0,
      startLeft: null,
      startUp: null,
      fieldGapX: null,
      fieldGapY: null,
      params: {},
    };
    let section = "";
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      if (/^Field\(s\):/i.test(line)) {
        section = "fields";
        continue;
      }
      if (/^Start Point/i.test(line)) {
        section = "start";
        continue;
      }
      if (/^Pattern Size:/i.test(line)) {
        section = "pattern";
        continue;
      }
      if (/^Dot Pitch:/i.test(line)) {
        section = "pitch";
        continue;
      }
      const origin = line.match(/^(Left|Up)\s*:\s*([-+]?\d*\.?\d+)$/i);
      if (origin && section === "start") {
        h[origin[1].toLowerCase() === "left" ? "startLeft" : "startUp"] =
          Number(origin[2]);
        continue;
      }
      const gap = line.match(/^([XY]) Field Gap\s*:\s*(.*)$/i);
      if (gap) {
        const values = gap[2]
          .split("/")
          .map((v) => v.trim())
          .filter(Boolean);
        h[gap[1].toUpperCase() === "X" ? "fieldGapX" : "fieldGapY"] =
          values.length && values.every((v) => /^[-+]?\d*\.?\d+$/.test(v))
            ? values.map(Number)
            : null;
        continue;
      }
      let m = line.match(/^X\s*=\s*([-+]?\d*\.?\d+)/i);
      if (m) {
        if (section === "fields") h.fieldsX = +m[1];
        else if (section === "pattern") h.patternX = +m[1];
        else if (section === "pitch") h.dotPitchX = +m[1];
        continue;
      }
      m = line.match(/^Y\s*=\s*([-+]?\d*\.?\d+)/i);
      if (m) {
        if (section === "fields") h.fieldsY = +m[1];
        else if (section === "pattern") h.patternY = +m[1];
        else if (section === "pitch") h.dotPitchY = +m[1];
        continue;
      }
      m = line.match(/^([^:=]+?)\s*[:=]\s*(.*)$/);
      if (m) h.params[m[1].trim()] = m[2];
    }
    return h;
  }

  return { bytesToLatin1, latin1ToBytes, parse };
})();
if (typeof module !== "undefined") module.exports = FldCore;
