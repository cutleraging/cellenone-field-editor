// Store the native files verbatim in a standard ZIP, without a network dependency.
function fieldFilesZip(files) {
  const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let bit = 0; bit < 8; bit++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
    return n;
  });
  const encoder = new TextEncoder();
  const local = [], directory = [], names = new Set();
  let offset = 0, directorySize = 0;
  if (files.length > 0xffff) throw Error("Too many files for one ZIP.");
  for (const file of files) {
    const key = file.name.toLowerCase();
    if (names.has(key) || /[/\\]/.test(file.name))
      throw Error("Use unique filenames without folder separators.");
    names.add(key);
    const name = encoder.encode(file.name);
    const data = FldFormat.bytes(file.text ?? atob(file.bytes));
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
