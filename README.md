# cellenONE Field Editor

A browser tool for editing and reviewing native cellenONE `.fld` dispensing layouts.

- **Target** shows the slide arrangement and native field geometry.
- **Field** edits target spots, source-well assignments, and dispense amounts. In Drop mode, enter the number of drops per source well. The native file stores each drop as its own one-drop entry.
- **Review** checks one file or compares a loaded experiment against a DMSO reference. For files with stored volumes in pL, it flags unequal dispense volumes within each target field.
- **Templates** stores reusable setups in your browser. The bundled 32plex TMT setup contains the seven native field files, from the DMSO moat through Pickup. Whole experiment review compares dispensing positions against `1_DMSO.fld` and counts cell spots and DMSO-only blanks.

[Open the editor](https://cutleraging.github.io/cellenone-field-editor/) or [download the standalone HTML](https://github.com/cutleraging/cellenone-field-editor/releases/latest/download/cellenone_field_editor.html) and open it in Chrome or Edge. The HTML works offline. The editor processes files in your browser. Use **Show other-file spots** to toggle outlines in Target and Field. Compare the DMSO reference and a cell dispense file to highlight DMSO-only blanks. Use **Session → Save current session** to download a project JSON, or **Session → Download all field files (ZIP)** to download the native layouts.

Use **Edit template** to rename template files and set their roles and DMSO reference. In Loaded files, use **Rename** or drag the reorder handle. The loaded order is retained in saved sessions and the session ZIP. Review downloads the active native field file and its review record together in one ZIP.

Check experimental field files in cellenONE before an instrument run, particularly when a target spot has assignments from multiple source wells.

## Build and verify

Use Node.js 22 or newer. The build has no package dependencies.

```sh
node build.cjs
node tests/format.test.cjs
```

The standalone editor is written to `docs/index.html`. The same file is used for GitHub Pages and offline use.
