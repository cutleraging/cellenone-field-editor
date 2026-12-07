// Deterministic, dependency-free standalone HTML build.
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const root = __dirname,
  src = path.join(root, "src");
const order = [
  "core/legacy-format.js",
  "core/format.js",
  "core/project.js",
  "core/recovery.js",
  "core/experiment.js",
  "core/template-zip.js",
  "ui/base.js",
  "ui/editing.js",
  "ui/review.js",
  "ui/usability.js",
  "ui/selection.js",
  "controller.js",
  "ui/experiments.js",
  "ui/files.js",
  "ui/volume-edit.js",
  "ui/navigation.js",
];
let body = fs.readFileSync(path.join(src, "template.html"), "utf8");
const logo = fs.readFileSync(path.join(src, "sidoli-lab.webp")).toString("base64");
body = body.replace("<!-- LAB_LOGO -->", `<img class="lab-logo" alt="Sidoli Lab" src="data:image/webp;base64,${logo}">`);
const dataDir = path.join(root, "fields");
const template = JSON.parse(fs.readFileSync(path.join(dataDir, "template.json"), "utf8"));
const readField = (name) => fs.readFileSync(path.join(dataDir, name)).toString("base64");
const example = readField("Default.fld");
const templateData = {
  ...template,
  files: template.files.map((file) => ({ ...file, bytes: readField(file.name) })),
};
const jsonForHtml = (value) => JSON.stringify(value).replace(/</g, () => "\\u003c");
const modules = order
  .map((name) => {
    const code = fs.readFileSync(path.join(src, name), "utf8");
    new vm.Script(code, { filename: name });
    return `\n// SOURCE: ${name}\n${code}`;
  })
  .join("\n");
const script = '"use strict";\n' + modules;
new vm.Script(script, { filename: "bundle.js" });
body = body.replace(
  "<!-- APP_BUNDLE -->",
  `<script id="template-data" type="application/json">${jsonForHtml(templateData)}</script>\n<script id="example-bytes" type="application/json">${jsonForHtml(example)}</script>\n<script>${script.replace(/<\/script/gi, "<\\/script")}</script>`,
);
const output = path.join(root, "docs");
fs.mkdirSync(output, { recursive: true });
fs.writeFileSync(path.join(output, "index.html"), body);
console.log("Built docs/index.html");
