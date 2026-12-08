const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  Format = require("../src/core/format.js"),
  Experiment = require("../src/core/experiment.js"),
  Project = require("../src/core/project.js");
function walk(p) {
  return fs
    .readdirSync(p, { withFileTypes: true })
    .flatMap((e) =>
      e.isDirectory() ? walk(path.join(p, e.name)) : [path.join(p, e.name)],
    );
}
const files = walk(path.resolve(__dirname, "../fields")).filter((f) =>
  f.endsWith(".fld"),
);
for (const f of files) {
  const raw = fs.readFileSync(f),
    doc = Format.parse(raw, f),
    out = Format.verify(doc);
  assert(raw.equals(Buffer.from(out.bytes)));
  const slots = Project.toSlots(doc),
    again = Project.fromSlots(doc, slots, doc.geometry);
  assert.equal(Format.dataSignature(again), Format.dataSignature(doc));
}
function fixture(mode = "False") {
  return `Comment: µ native\r\nField(s):\r\nX = 2\r\nY = 1\r\nStart Point\r\nLeft: 10\r\nUp: 20\r\nX Field Gap:100/200/\r\nY Field Gap:9000/\r\nPattern Size:\r\nX = 2\r\nY = 3\r\nDot Pitch:\r\nX = 250\r\nY = 300\r\nVolume Entry:\r\n${mode}Field Data:\r\n[0, 0, 0]\r\n1/1\t1A1,\t1,\r\n1/2\t\t\r\n1/3\t\t\r\n2/1\t\t\r\n2/2\t\t\r\n2/3\t1B1,\t2,\r\n\r\n[1, 0, 0]\r\n1/1\t\t\r\n1/2\t\t\r\n1/3\t\t\r\n2/1\t\t\r\n2/2\t\t\r\n2/3\t\t\r\n\r\nTrailer: preserved\r\n`;
}
const doc = Format.parse(fixture());
doc.fields[0].spots["2/3"][0].value = "3";
const changed = Format.verify(doc);
assert.equal(Format.parse(changed.text).fields[0].spots["2/3"][0].value, "3");
assert(changed.text.includes("Comment: µ native\r\n"));
assert.deepEqual(Format.parse(changed.text).geometry.gapsX, [100, 200]);
doc.geometry.startLeft = 30;
assert.equal(Format.parse(Format.verify(doc).text).geometry.startLeft, 30);
doc.fields[0].spots["3/1"] = [{ well: "1A1", value: "1" }];
assert.throws(() => Format.serialize(doc), /outside/);
delete doc.fields[0].spots["3/1"];
doc.fields[0].spots["2/3"].push({ well: "1C1", value: "1" });
assert.throws(() => Format.serialize(doc), /multi-source/);
const volume = Format.parse(fixture("True"));
volume.fields[0].spots["2/3"][0].value = "0.25";
assert.equal(
  Format.parse(Format.verify(volume).text).fields[0].spots["2/3"][0].value,
  "0.25",
);
const base = Format.parse(fixture()),
  other = Format.parse(fixture());
other.geometry.rows = 3;
assert.throws(() => Project.merge(base, [{ doc: other }]), /geometry/);
for (const key of ["fieldsY", "gapsX", "gapsY"]) {
  const different = structuredClone(base);
  if (key === "fieldsY") different.geometry[key]++;
  else different.geometry[key].push(250);
  assert.equal(Format.aligned(base, different), false);
  assert.throws(() => Project.merge(base, [{ doc: different }]), /geometry/);
}
assert.equal(Project.merge(base, [{ doc: base }]).conflicts.length, 2);
for (const [active, overlay] of [[base, volume], [volume, base]]) {
  assert.throws(
    () => Project.merge(active, [{ doc: active }, { doc: overlay }]),
    /Drop-count and stored-volume files cannot be merged/,
  );
  assert.equal(Project.merge(active, [{ doc: active }]).doc.mode, active.mode);
}
const converted = Format.parse(fixture());
converted.mode = "volume";
converted.fields[0].spots["1/1"][0].value = "0.5";
assert.equal(Format.parse(Format.verify(converted).bytes).mode, "volume");
converted.mode = "drops";
converted.fields[0].spots["1/1"][0].value = "1";
assert.equal(Format.parse(Format.verify(converted).bytes).mode, "drops");
assert.equal(Experiment.roleFor({ name: "Run_cells.fld", mode: "volume" }), "cells");
assert.equal(Experiment.roleFor({ name: "6_Pickup.fld", mode: "drops" }), "pickup");
assert.equal(Experiment.modeIssues(Format.parse(fixture()), "cells")[0].field, 1);
const repeatedDrops = Format.parse(fixture());
repeatedDrops.fields[0].spots["1/1"] = Array.from({ length: 3 }, () => ({ well: "1A1", value: "1" }));
repeatedDrops.fields[0].spots["2/3"] = Array.from({ length: 15 }, () => ({ well: "1B1", value: "1" }));
const repeatedBytes = Format.verify(repeatedDrops);
assert.match(repeatedBytes.text, /1\/1\t1A1,1A1,1A1,\t1,1,1,/);
assert.deepEqual(Format.parse(repeatedBytes.bytes).fields[0].spots, repeatedDrops.fields[0].spots);
assert.deepEqual(Format.validate(repeatedDrops), []);
assert.deepEqual(Experiment.modeIssues(repeatedDrops, "cells"), []);
assert.deepEqual(Experiment.volumeIssues(repeatedDrops), []);

const fieldVolumes = Format.parse(fixture("True"));
fieldVolumes.fields[0].spots = {
  "1/1": [{ well: "1A1", value: "0.25" }],
  "2/3": [{ well: "1B1", value: "0.250" }],
};
fieldVolumes.fields[1].spots["1/3"] = [{ well: "1B1", value: "0.75" }];
assert.deepEqual(Experiment.volumeIssues(fieldVolumes), []);
fieldVolumes.fields[1].spots["1/3"].push({ well: "1B1", value: "0.125" });
const volumeFindings = Experiment.volumeIssues(fieldVolumes);
assert.equal(volumeFindings.length, 1);
assert.equal(volumeFindings[0].field, 2);
assert.deepEqual(volumeFindings[0].keys, ["1/3"]);
assert.match(volumeFindings[0].message, /0\.125, 0\.75 pL/);
const malformedSpot = fixture().replace("1/1\t1A1,\t1,", "1/1\t1A1,");
assert.throws(() => Format.parse(malformedSpot), /Invalid spot line/);
assert.throws(() => Format.parse(fixture().replace("1/1\t1A1,\t1,", "1/1\t1A1,,1B1,\t1,2,")), /Invalid source-well/);
assert.throws(() => Format.parse(fixture().replace("X = 2\r\nY = 3", "X = 501\r\nY = 3")), /Pattern dimensions/);
const tiny = Format.parse(fixture());
tiny.geometry.startLeft = -2e-8;
tiny.geometry.pitchFirst = 1e-7;
tiny.geometry.gapsX[0] = 5e-9;
assert.deepEqual(Format.parse(Format.verify(tiny).bytes).geometry, tiny.geometry);
assert.throws(() => Format.verify(Format.parse(fixture().replace("µ", "λ"))), /Latin-1/);
const twoSlides = Format.parse(fixture()
  .replace("Y = 1", "Y = 2")
  .replace("9000/", "9000/9100/")
  .replace("Trailer:", "[2, 40, 0]\r\n1/1\t1A1,\t1,\r\nSlide 2 metadata\r\n\r\n[3, 0, 0]\r\n1/1\t\t\r\n\r\nTrailer:"));
const enlarged = Project.fromSlots(twoSlides, Project.toSlots(twoSlides),
  { ...twoSlides.geometry, fieldsX: 3, gapsX: [100, 200, 300] });
const resized = Format.parse(Format.verify(enlarged).bytes);
assert.deepEqual(resized.fields.map((field) => field.index), [0, 1, 2, 3, 4, 5]);
assert.equal(resized.fields[3].marker, "[3, 40, 0]");
assert.deepEqual(resized.source.extras[3], ["Slide 2 metadata"]);
assert.deepEqual(resized.fields[3].spots["1/1"], twoSlides.fields[2].spots["1/1"]);
console.log(
  `PASS: ${files.length} exact round trips; native slot mapping and marker preservation; malformed input; Latin-1; decimal geometry and volume; multi-source and merge checks.`,
);
module.exports = { fixture };
