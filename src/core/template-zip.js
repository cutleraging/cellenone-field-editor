function portableFilename(value) {
  const name = value.replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g, "_").trim().replace(/[. ]+$/, "");
  if (!name) return "download";
  return /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name) ? "_" + name : name;
}
function fieldFilename(value) {
  const input = value.trim(), name = /\.fld$/i.test(input) ? input : input + ".fld";
  if (!input || !name.slice(0, -4).trim() || portableFilename(name) !== name ||
      /[. ]\.fld$/i.test(name))
    throw Error("Enter a filename without folder separators or special filename characters.");
  return name;
}

// Store the original bytes in a standard ZIP. Disambiguate older duplicate names.
function fieldFilesZip(files) {
  const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let bit = 0; bit < 8; bit++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
    return n;
  });
  const encoder = new TextEncoder();
  const local = [], directory = [], used = new Set();
  const filenames = files.map((file) => portableFilename(file.name));
  const reserved = new Set(filenames.map((name) => name.toLowerCase()));
  let offset = 0, directorySize = 0;
  if (files.length > 0xffff) throw Error("Too many files for one ZIP.");
  for (const [index, file] of files.entries()) {
    let filename = filenames[index];
    if (used.has(filename.toLowerCase())) {
      const [, stem, extension = ""] = filename.match(/^(.*?)(\.[^.]+)?$/);
      let suffix = 2;
      do { filename = `${stem} (${suffix++})${extension}`; }
      while (used.has(filename.toLowerCase()) || reserved.has(filename.toLowerCase()));
    }
    used.add(filename.toLowerCase());
    const name = encoder.encode(filename);
    const data = file.data ?? FldFormat.bytes(file.text ?? atob(file.bytes));
    if (name.length > 0xffff || offset + data.length + name.length + 30 > 0xffffffff)
      throw Error("The field files are too large for a ZIP download.");
    let crc = 0xffffffff;
    for (const byte of data) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
    const header = (size, signature, central = false) => {
      const view = new DataView(new ArrayBuffer(size));
      view.setUint32(0, signature, true);
      if (central) view.setUint16(4, 20, true);
      const start = central ? 6 : 4;
      view.setUint16(start, 20, true);
      view.setUint16(start + 2, 0x800, true); // UTF-8 filenames
      view.setUint16(start + 8, 0x21, true); // DOS date, January 1, 1980
      view.setUint32(start + 10, (crc ^ 0xffffffff) >>> 0, true);
      view.setUint32(start + 14, data.length, true);
      view.setUint32(start + 18, data.length, true);
      view.setUint16(start + 22, name.length, true);
      if (central) view.setUint32(42, offset, true);
      return view.buffer;
    };
    local.push(header(30, 0x04034b50), name, data);
    directory.push(header(46, 0x02014b50, true), name);
    offset += 30 + name.length + data.length;
    directorySize += 46 + name.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, offset, true);
  return new Blob([...local, ...directory, end.buffer], { type: "application/zip" });
}
