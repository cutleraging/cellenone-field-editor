// Review, edit history, and dispensing operations.
const links = (s) =>
  s ? [{ well: s.well, value: s.value }, ...(s.extra || [])] : [];
const pack = (a) =>
  a.length
    ? {
        ...a[0],
        ...(a.length > 1 ? { extra: a.slice(1).map((x) => ({ ...x })) } : {}),
      }
    : null;
const dropsAt = (s) => links(s).reduce((n, a) => n + Number(a.value), 0);
const maxDropsPerWell = 1000;
function dispenseLinks(well, amount = $("drops").value) {
  return productionMode === "volume"
    ? [{ well, value: amount }]
    : Array.from({ length: Number(amount) }, () => ({ well, value: "1" }));
}
function dispenseInputMessage() {
  return productionMode === "volume" ? "Enter a volume greater than zero (pL)."
    : `Enter a whole number of drops from 1 to ${maxDropsPerWell.toLocaleString()}.`;
}
const clone = (x) => structuredClone(x);
const r3 = {
  protected: new Set(),
  wellSelection: new Set(),
  wellDrag: null,
  history: [],
  redo: [],
  actions: [],
  pending: null,
  move: null,
  reviewRevision: -1,
  revision: 0,
  baseline: null,
  focus: [],
  accepted: [],
  rules: { allowed: "", empty: "", counts: "", match: "", sets: "" },
  findings: [],
  clipboard: null,
};
function snapshot() {
  return {
    fields: fields.map((f) => [...f].map(([k, s]) => [k, clone(s)])),
    geometry: geo(),
    plate: v2.plate,
    protected: [...r3.protected],
    rules: clone(r3.rules),
  };
}
function restore(s) {
  s.fields.forEach((f, i) => (fields[i] = new Map(clone(f))));
  for (const [k, v] of Object.entries(s.geometry)) $(k).value = v;
  v2.plate = s.plate;
  $("plateSize").value = s.plate;
  r3.protected = new Set(s.protected);
  r3.rules = clone(s.rules);
  if (!ids().includes(state.field)) state.field = ids()[0];
  v2.rect = null;
  state.spotWindow = null;
  state.selected = null;
  v2.hoverWell = null;
  v2.hoverKey = null;
}
let lastSnapshot = snapshot();
r3.baseline = clone(lastSnapshot);
const originalSnapshot = clone(lastSnapshot);
function same(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}
function record(name) {
  const after = snapshot();
  if (same(lastSnapshot, after)) return;
  const protectedFields = new Map();
  for (const id of lastSnapshot.protected) {
    const [fi, key] = id.split(":");
    if (!protectedFields.has(fi)) protectedFields.set(fi, new Map(lastSnapshot.fields[+fi]));
    const old = protectedFields.get(fi).get(key);
    const now = fields[+fi].get(key);
    if (!same(old, now)) {
      restore(lastSnapshot);
      refresh();
      toast(
        "Operation blocked: it would change protected spots. Unprotect them first.",
      );
      return;
    }
  }
  r3.history.push({ name, before: lastSnapshot, after });
  r3.redo = [];
  r3.actions.push({
    name,
    time: new Date().toISOString(),
  });
  r3.revision++;
  r3.accepted = [];
  lastSnapshot = clone(after);
  updateStatus();
  if (state.tab === "review") renderReview();
}
function change(name, fn) {
  fn();
  record(name);
  refresh();
}
undo = () => {
  const h = r3.history.pop();
  if (!h) return;
  r3.redo.push(h);
  restore(h.before);
  lastSnapshot = snapshot();
  r3.revision++;
  r3.accepted = [];
  r3.actions.push({
    name: "Undo: " + h.name,
    time: new Date().toISOString(),
  });
  refresh();
};
function redo() {
  const h = r3.redo.pop();
  if (!h) return;
  r3.history.push(h);
  restore(h.after);
  lastSnapshot = snapshot();
  r3.revision++;
  r3.accepted = [];
  r3.actions.push({
    name: "Redo: " + h.name,
    time: new Date().toISOString(),
  });
  refresh();
}
$("undo").insertAdjacentHTML(
  "afterend",
  '<button id="redo" disabled>↷ Redo</button>',
);
$("undo").onclick = () => undo();
$("redo").onclick = redo;
updateStatus = () => {
  $("undo").disabled = !r3.history.length;
  $("undo").textContent = r3.history.length
    ? "↶ " + r3.history.at(-1).name
    : "↶ Undo";
  $("undo").title = "Undo last operation (Command/Ctrl Z)";
  $("redo").disabled = !r3.redo.length;
  $("redo").title = r3.redo.length
    ? "Redo: " + r3.redo.at(-1).name
    : "Nothing to redo";
  $("navContext").textContent =
    `Slide ${Math.floor(state.field / 4) + 1} · Field ${state.field + 1}`;
  $("footerStatus").textContent =
    `${ids().length} visible fields · ${r3.history.length} undo steps · ${r3.reviewRevision === r3.revision ? "Review current" : "Review out of date"}`;
};
// Observe original paint/geometry handlers. Named transactions cover newer operations.
document.addEventListener("pointerup", () =>
  queueMicrotask(() =>
    record(
      (state.tool === "erase" ? "Erase" : "Paint") +
        " in Field " +
        (state.field + 1),
    ),
  ),
);
document.addEventListener("change", (e) =>
  queueMicrotask(() => {
    if (Object.keys(geo()).includes(e.target.id))
      record("Change target geometry");
    else if (e.target.id === "plateSize") record("Change source plate format");
  }),
);
document.addEventListener(
  "keydown",
  (e) => {
    if (
      ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)
    )
      return;
    if (
      (e.ctrlKey || e.metaKey) &&
      ((e.shiftKey && e.key.toLowerCase() === "z") ||
        e.key.toLowerCase() === "y")
    ) {
      e.preventDefault();
      e.stopImmediatePropagation();
      redo();
    }
  },
  true,
);
color = (w) => {
  const m = w.match(/^(\d*)([A-P])(\d+)$/);
  const i = m
    ? (+(m[1] || 1) - 1) * 384 + (m[2].charCodeAt(0) - 65) * 24 + (+m[3] - 1)
    : 0;
  return `hsl(${(i * 137.50776405 + 205) % 360} 65% 46%)`;
};
// Target operations move to a context menu.
document.querySelector("#targetView .clipboard-bar").hidden = true;
document.querySelector("#fieldView .clipboard-bar").hidden = true;
document.querySelector(".target-bar .sub").textContent =
  "Click to select · right-click for field or slide actions";
document.querySelector("#fieldView > .instructions").textContent =
  "Select: drag a window around spots, then drag inside it to move directly. Moves cannot overlap other spots or protected positions. Right-click to copy, cut, delete, assign, or protect. Paste opens a destination preview. Source-plate selections use the same window and right-click workflow. Squares indicate more than one total drop.";
const menu = document.createElement("div");
menu.id = "contextMenu";
menu.role = "menu";
menu.hidden = true;
document.body.append(menu);
function showMenu(e, items) {
  e.preventDefault();
  menu.replaceChildren();
  for (const [label, fn, disabled] of items) {
    const b = document.createElement("button");
    b.textContent = label;
    b.role = "menuitem";
    b.disabled = !!disabled;
    b.onclick = () => {
      menu.hidden = true;
      fn();
    };
    menu.append(b);
  }
  menu.hidden = false;
  menu.scrollTop = 0;
  const anchor = { left: e.clientX, top: e.clientY, bottom: e.clientY };
  // Source-well menus can add actions after the shared menu is built.
  queueMicrotask(() => { if (!menu.hidden) placePopup(menu, anchor); });
}
document.addEventListener("pointerdown", (e) => {
  if (!menu.contains(e.target)) menu.hidden = true;
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    menu.hidden = true;
    r3.move = null;
    r3.pending = null;
    $("pasteDialog").close();
  }
});
function targetCopy(scope, cut = false) {
  const start =
    scope === "slide" ? Math.floor(state.field / 4) * 4 : state.field;
  const list = Array.from(
    { length: scope === "slide" ? geo().fieldCount : 1 },
    (_, i) => start + i,
  );
  r3.clipboard = {
    kind: scope,
    mode: productionMode,
    grid: [geo().rows, geo().cols, geo().pitchX, geo().pitchY],
    data: list.map((i) => clone([...fields[i]])),
  };
  if (cut)
    change(
      `Cut ${scope === "slide" ? "Slide " + (start / 4 + 1) : "Field " + (start + 1)}`,
      () => list.forEach((i) => fields[i].clear()),
    );
  toast(
    `${scope} ${cut ? "cut" : "copied"}. Right-click the destination to paste.`,
  );
}
const targetR2 = renderTarget;
renderTarget = () => {
  targetR2();
  document.querySelectorAll(".field-tile").forEach(
    (b) =>
      (b.oncontextmenu = (e) => {
        selectField(+b.dataset.field);
        showMenu(e, [
          ["Copy field", () => targetCopy("field")],
          ["Cut field (empty source)", () => targetCopy("field", true)],
          ["Copy whole slide", () => targetCopy("slide")],
          ["Cut whole slide (empty sources)", () => targetCopy("slide", true)],
          [
            "Paste field here",
            () => targetPaste("field"),
            r3.clipboard?.kind !== "field",
          ],
          [
            "Paste slide here",
            () => targetPaste("slide"),
            r3.clipboard?.kind !== "slide",
          ],
        ]);
      }),
  );
  document.querySelectorAll(".slide-label").forEach(
    (b, i) =>
      (b.oncontextmenu = (e) => {
        selectField(i * 4);
        showMenu(e, [
          ["Copy slide", () => targetCopy("slide")],
          ["Cut slide (empty sources)", () => targetCopy("slide", true)],
          [
            "Paste slide here",
            () => targetPaste("slide"),
            r3.clipboard?.kind !== "slide",
          ],
        ]);
      }),
  );
};
// One preview pipeline for target and spot moves/pastes, including protected destinations.
document.body.insertAdjacentHTML(
  "beforeend",
  `<dialog id="pasteDialog"><h2 id="pasteTitle">Preview paste</h2><p id="pasteSummary"></p><div class="table-scroll" style="height:180px"><table><thead><tr><th>Field</th><th>Position</th><th>Destination</th><th>Incoming</th></tr></thead><tbody id="pasteRows"></tbody></table></div><p><label>On occupied destinations <select id="pastePolicy"><option value="replace">Replace occupied spots</option><option value="fill">Fill empty spots only</option></select></label></p><p><label><input type="checkbox" id="clearEmpty"> Empty positions in the copied region clear existing assignments</label></p><p id="pasteHelp"></p><div class="row"><button id="cancelPaste">Cancel</button><button id="confirmPaste" class="primary">Apply</button></div></dialog>`,
);
const fmt = (s) =>
  links(s)
    .map((a) => `${a.well}: ${a.value}`)
    .join(" + ") || "empty";
function preview(name, items, source = []) {
  r3.pending = { name, items, source };
  r3.focus = items.filter((x) => x.key).map((x) => ({ fi: x.fi, key: x.key }));
  drawField();
  const g = geo();
  let conflict = 0,
    out = 0,
    locked = 0;
  for (const x of items) {
    const [r, c] = keyParts(x.key);
    x.out = !fields[x.fi] || r < 1 || c < 1 || r > g.rows || c > g.cols;
    if (x.out) out++;
    else if (fields[x.fi].has(x.key)) conflict++;
    if (r3.protected.has(x.fi + ":" + x.key)) locked++;
  }
  for (const s of source) if (r3.protected.has(s.fi + ":" + s.key)) locked++;
  $("pasteTitle").textContent = name + " — preview";
  $("pasteSummary").textContent =
    `${items.length} destination positions · ${conflict} occupied (amber) · ${out} out of bounds (red) · ${locked} protected.`;
  $("pasteRows").replaceChildren(
    ...items.slice(0, 300).map((x) => {
      const tr = document.createElement("tr");
      tr.style.background = x.out
        ? "#ffe0e0"
        : fields[x.fi]?.has(x.key)
          ? "#fff0ca"
          : "";
      for (const t of [
        x.fi + 1,
        x.key,
        x.out ? "OUTSIDE FIELD" : fmt(fields[x.fi].get(x.key)),
        fmt(x.value),
      ]) {
        const td = document.createElement("td");
        td.textContent = t;
        tr.append(td);
      }
      return tr;
    }),
  );
  $("clearEmpty").checked = false;
  $("pastePolicy").value = "replace";
  $("pasteHelp").textContent =
    out || locked
      ? "Resolve out-of-bounds or protected positions before applying."
      : "Default: copied empty positions leave destinations unchanged. Fill empty skips occupied destinations; skipped move sources stay in place.";
  $("confirmPaste").disabled = !!(out || locked);
  $("pasteDialog").showModal();
}
$("cancelPaste").onclick = () => {
  r3.pending = null;
  r3.focus = [];
  $("pasteDialog").close();
  drawField();
};
$("confirmPaste").onclick = () => {
  const p = r3.pending;
  if (!p) return;
  const fill = $("pastePolicy").value === "fill",
    clear = $("clearEmpty").checked;
  change(p.name, () => {
    const chosen = p.items.filter(
      (x) => !(fill && fields[x.fi].has(x.key)) && (x.value || clear),
    );
    const sources = new Set(
      chosen.filter((x) => x.from).map((x) => x.from.fi + ":" + x.from.key),
    );
    for (const id of sources) {
      const [fi, k] = id.split(":");
      fields[+fi].delete(k);
    }
    for (const x of chosen) {
      if (x.value) fields[x.fi].set(x.key, clone(x.value));
      else fields[x.fi].delete(x.key);
    }
  });
  r3.pending = null;
  r3.move = null;
  r3.focus = [];
  $("pasteDialog").close();
  refresh();
};
function targetPaste(kind) {
  if (!["field", "slide"].includes(kind) || r3.clipboard?.kind !== kind) return;
  const clipboard = r3.clipboard;
  const start = kind === "slide" ? Math.floor(state.field / 4) * 4 : state.field;
  if (kind === "slide" && clipboard.data.length !== geo().fieldCount)
    return toast("Paste blocked: this slide has a different number of fields.");
  replaceTargetFields(kind === "slide" ? "Paste slide" : "Paste field",
    clipboard.data.map((entries, i) => ({ slot: start + i, entries })));
}
function replaceTargetFields(name, destinations) {
  const { rows, cols, pitchX, pitchY } = geo();
  if (r3.clipboard.mode !== productionMode || !same(r3.clipboard.grid, [rows, cols, pitchX, pitchY]) ||
    destinations.some(({ slot, entries }) => !ids().includes(slot) || entries.some(([key, spot]) =>
      !inGrid(key) || keyParts(key).some((n) => n < 1) || links(spot).some((link) => !wellOnPlate(link.well)))))
    return toast("Paste blocked: the destination geometry or dispensing mode is incompatible.");
  const replacements = destinations.map(({ slot, entries }) => ({ slot, replacement: new Map(clone(entries)) }));
  if (replacements.some(({ slot, replacement }) => [...fields[slot]].some(([key, spot]) =>
    r3.protected.has(slot + ":" + key) && !same(spot, replacement.get(key)))))
    return toast("Paste blocked: it would change a protected position.");
  change(name, () => replacements.forEach(({ slot, replacement }) => { fields[slot] = replacement; }));
}

function selectedKeys() {
  const r = v2.rect;
  const keys = [];
  if (r)
    for (let y = 0; y < r.h; y++)
      for (let x = 0; x < r.w; x++) keys.push(r.r + y + "/" + (r.c + x));
  return keys;
}
function spotCopy(cut = false) {
  if (!v2.rect) return;
  r3.clipboard = { ...clone(rectPayload(v2.rect)), mode: productionMode };
  if (cut)
    change("Cut spots in Field " + (state.field + 1), () =>
      selectedKeys().forEach((k) => fields[state.field].delete(k)),
    );
  toast("Right-click a destination spot and choose Paste.");
}

// Direct window dragging is atomic: own-source overlap is allowed,
// external assignments anywhere in the destination footprint are not.
function windowMoveIssue(row, col, from) {
  const g = geo(),
    f = fields[state.field];
  if (
    row < 1 ||
    col < 1 ||
    row + from.h - 1 > g.rows ||
    col + from.w - 1 > g.cols
  )
    return "The selected window must stay inside the field.";
  for (let y = 0; y < from.h; y++)
    for (let x = 0; x < from.w; x++) {
      const key = row + y + "/" + (col + x);
      const inSource =
        row + y >= from.r &&
        row + y < from.r + from.h &&
        col + x >= from.c &&
        col + x < from.c + from.w;
      if (f.has(key) && !inSource)
        return "Move blocked: the destination window overlaps other spots.";
      if (
        r3.protected.has(state.field + ":" + key) ||
        r3.protected.has(state.field + ":" + (from.r + y + "/" + (from.c + x)))
      )
        return "Move blocked: the window includes protected positions.";
    }
  return null;
}
function moveWindow(payload, row, col, from) {
  const issue = windowMoveIssue(row, col, from);
  if (issue) {
    toast(issue);
    return false;
  }
  change("Move spots in Field " + (state.field + 1), () => {
    clearRect(from);
    for (const [y, x, value] of payload.data)
      if (value)
        fields[state.field].set(row + y + "/" + (col + x), clone(value));
    v2.rect = { r: row, c: col, h: payload.h, w: payload.w };
    state.selected = row + "/" + col;
  });
  return true;
}

putRect = (payload, row, col, from = null) => {
  if (!from && payload.mode !== productionMode)
    return toast("Paste blocked: the copied spots use a different dispensing mode.");
  if (payload.data.some(([, , spot]) => links(spot).some((link) => !wellOnPlate(link.well))))
    return toast("Paste blocked: copied wells do not fit the source plate.");
  const items = payload.data.map(([y, x, s]) => ({
    fi: state.field,
    key: row + y + "/" + (col + x),
    value: s,
    from: from
      ? { fi: state.field, key: from.r + y + "/" + (from.c + x) }
      : null,
  }));
  preview(
    (from ? "Move" : "Paste") + " spots in Field " + (state.field + 1),
    items,
    items.filter((x) => x.from).map((x) => x.from),
  );
  return true;
};
function spotMenu(e) {
  const h = hit(e);
  if (!h) return;
  if (!inside(h)) {
    v2.rect = rect(h, h);
    state.selected = h.key;
  }
  drawField();
  showMenu(e, [
    [
      "Move selected spots…",
      () => {
        r3.move = {
          payload: clone(rectPayload(v2.rect)),
          from: { ...v2.rect },
          field: state.field,
        };
        toast("Click the upper-left destination spot.");
      },
    ],
    ["Copy selected spots", () => spotCopy()],
    ["Cut selected spots", () => spotCopy(true)],
    [
      "Paste spots here…",
      () => {
        const [r, c] = keyParts(state.selected || h.key);
        putRect(r3.clipboard, r, c);
      },
      r3.clipboard?.kind !== "spots",
    ],
    [
      "Delete selected assignments",
      () =>
        change("Delete spots in Field " + (state.field + 1), () =>
          selectedKeys().forEach((k) => fields[state.field].delete(k)),
        ),
    ],
    [
      "Assign selected source well (replace links)",
      () => {
        if (!validDispenseInput()) return toast(dispenseInputMessage());
        change("Assign " + state.well, () =>
          selectedKeys().forEach((k) =>
            fields[state.field].set(k, pack(dispenseLinks(state.well))),
          ),
        );
      },
    ],
    [
      productionMode === "volume" ? "Set volume for selected spots…" : "Set drop count for selected spots…",
      () => openDispenseEditor({ keys: selectedKeys() }),
    ],
    [
      "Protect selected positions",
      () =>
        change("Protect selected spots", () =>
          selectedKeys().forEach((k) =>
            r3.protected.add(state.field + ":" + k),
          ),
        ),
    ],
    [
      "Unprotect selected positions",
      () =>
        change("Unprotect selected spots", () =>
          selectedKeys().forEach((k) =>
            r3.protected.delete(state.field + ":" + k),
          ),
        ),
    ],
  ]);
}
canvas.oncontextmenu = spotMenu;
const downR2 = canvas.onpointerdown;
canvas.onpointerdown = (e) => {
  if (e.button === 0 && r3.move) {
    const h = hit(e);
    if (h && state.field === r3.move.field)
      putRect(r3.move.payload, h.row, h.col, r3.move.from);
    return;
  }
  downR2(e);
};
// Source plate: A1 is lower left. Rectangle selection is distinct from paint source.
function wellCoord(w) {
  const m = w.match(/^(\d*)([A-P])(\d+)$/);
  return m ? { p: +(m[1] || 1), a: m[2].charCodeAt(0) - 65, n: +m[3] } : null;
}
renderPlate = () => {
  const nc = v2.plate === 96 ? 8 : 16,
    nr = v2.plate === 96 ? 12 : 24,
    used = new Set(
      [...fields[state.field].values()].flatMap((s) =>
        links(s).map((a) => a.well),
      ),
    );
  $("plate").replaceChildren();
  $("plate").style.gridTemplateColumns = `19px repeat(${nc},minmax(0,1fr))`;
  const axis = (t) => {
    const e = document.createElement("span");
    e.className = "axis";
    e.textContent = t;
    return e;
  };
  for (let n = nr; n >= 1; n--) {
    $("plate").append(axis(n));
    for (let a = 0; a < nc; a++) {
      const w = "1" + String.fromCharCode(65 + a) + n,
        b = document.createElement("button");
      b.className =
        "well" +
        (used.has(w) ? " used" : "") +
        (state.well === w ? " active" : "") +
        (r3.wellSelection.has(w) ? " source-selected" : "");
      b.dataset.well = w;
      b.title = w;
      b.setAttribute("aria-label", "Source well " + w);
      b.style.background = color(w);
      b.style.opacity = used.has(w) ? "1" : ".65";
      b.oncontextmenu = (e) => sourceMenu(e, w);
      b.onpointerdown = (e) => {
        if (e.button !== 0) return;
        if (r3.wellMove) {
          r3.wellMove = false;
          sourcePaste(w, true);
          return;
        }
        e.preventDefault();
        b.focus();
        r3.wellDrag = { start: w };
        if (!e.ctrlKey && !e.metaKey) r3.wellSelection.clear();
        r3.wellSelection.add(w);
        state.well = w;
        state.tool = "select";
        setTool("select");
        $("activeWell").textContent = w;
        paintWellSelection();
      };
      b.onpointerenter = () => {
        if (r3.wellDrag) {
          const x = wellCoord(r3.wellDrag.start),
            y = wellCoord(w);
          r3.wellSelection.clear();
          for (let aa = Math.min(x.a, y.a); aa <= Math.max(x.a, y.a); aa++)
            for (let nn = Math.min(x.n, y.n); nn <= Math.max(x.n, y.n); nn++)
              r3.wellSelection.add("1" + String.fromCharCode(65 + aa) + nn);
          paintWellSelection();
        }
      };
      $("plate").append(b);
    }
  }
  $("plate").append(axis(""));
  for (let a = 0; a < nc; a++)
    $("plate").append(axis(String.fromCharCode(65 + a)));
  document.querySelector(".plate-label").textContent =
    `Plate 1 · A1 lower left · drag to select wells; right-click for actions`;
  $("plate").setAttribute("aria-label", v2.plate + "-well source plate");
  const outside = [...fields[state.field].values()]
    .flatMap(links)
    .filter((a) => !wellOnPlate(a.well)).length;
  $("plateNotice").textContent = outside
    ? `${outside} dispense links are outside this plate format; retained for review.`
    : "";
};
function paintWellSelection() {
  $("activeWell").textContent = r3.wellSelection.size > 1
    ? r3.wellSelection.size + " source wells" : [...r3.wellSelection][0] || state.well;
  document
    .querySelectorAll(".well")
    .forEach((b) =>
      b.classList.toggle(
        "source-selected",
        r3.wellSelection.has(b.dataset.well),
      ),
    );
}
document.addEventListener("pointerup", () => {
  r3.wellDrag = null;
});
function sourceCopy(cut = false) {
  const wells = [...r3.wellSelection],
    coords = wells.map(wellCoord),
    amin = Math.min(...coords.map((c) => c.a)),
    nmin = Math.min(...coords.map((c) => c.n));
  const entries = [];
  scopeFields().forEach((fi) => {
    const f = fields[fi];
    for (const [key, s] of f)
      for (const a of links(s))
        if (r3.wellSelection.has(a.well)) {
          const c = wellCoord(a.well);
          entries.push({
            fi,
            key,
            da: c.a - amin,
            dn: c.n - nmin,
            link: clone(a),
          });
        }
  });
  r3.clipboard = { kind: "wells", mode: productionMode, entries, wells: [...r3.wellSelection] };
  if (cut)
    change("Cut selected source-well links", () =>
      scopeFields().forEach((fi) => {
        const f = fields[fi];
        for (const [k, s] of f) {
          const a = pack(links(s).filter((x) => !r3.wellSelection.has(x.well)));
          if (a) f.set(k, a);
          else f.delete(k);
        }
      }),
    );
  toast(
    `${entries.length} dispense links ${cut ? "cut" : "copied"}. Paste onto a source well to add mapped links.`,
  );
}
function missingCopiedDrops(additions, removedWells = []) {
  if (productionMode !== "drops") return additions;
  // Add a copied pattern's multiplicity without adding those drops again on repeat paste.
  const remaining = new Map();
  return additions.filter(({ fi, key, link }) => {
    const id = fi + ":" + key + ":" + link.well;
    if (!remaining.has(id)) remaining.set(id, removedWells.includes(link.well) ? 0 :
      links(fields[fi].get(key)).filter((existing) => existing.well === link.well).length);
    const count = remaining.get(id);
    if (count === 0) return true;
    remaining.set(id, count - 1);
    return false;
  });
}
function sourcePaste(w, move = false) {
  const c = wellCoord(w),
    p = r3.clipboard;
  if (p?.kind !== "wells") return;
  if (p.mode !== productionMode)
    return toast("Paste blocked: the copied wells use a different dispensing mode.");
  const mapped = p.entries
    .filter((e) => scopeFields().includes(e.fi))
    .map((e) => ({
      ...e,
      link: {
        ...e.link,
        well: "1" + String.fromCharCode(65 + c.a + e.da) + (c.n + e.dn),
      },
    }));
  if (!mapped.length) return toast("The copied wells have no dispenses in this field.");
  if (mapped.some((e) => !inGrid(e.key))) return toast("Paste blocked: copied spots do not fit this field.");
  if (mapped.some((e) => !wellOnPlate(e.link.well)))
    return toast("The copied well region does not fit this plate.");
  const additions = missingCopiedDrops(mapped, move ? p.wells : []);
  if (additions.some((e) => r3.protected.has(e.fi + ":" + e.key)))
    return toast("Paste blocked: target links include protected spots.");
  $("sourcePasteText").textContent =
    `Scope: ${scopeName()}. ${new Set(additions.map((e) => e.fi + ":" + e.key)).size} target positions, ${additions.reduce((n, e) => n + Number(e.link.value), 0)} added ${productionMode === "volume" ? "pL" : "drops"}. ${move ? "Move" : "Add"} ${additions.length} dispense links at their original target positions, mapped from ${w}. ${move ? "Selected original well links will be removed." : "Existing links remain."}`;
  $("sourceDialog").showModal();
  $("confirmSource").onclick = () => {
    change((move ? "Move" : "Paste") + " source wells at " + w, () => {
      if (move)
        scopeFields().forEach((fi) => {
          const f = fields[fi];
          for (const [key, s] of f) {
            const remaining = pack(
              links(s).filter((a) => !p.wells.includes(a.well)),
            );
            if (remaining) f.set(key, remaining);
            else f.delete(key);
          }
        });
      for (const e of additions)
        fields[e.fi].set(
          e.key,
          pack([...links(fields[e.fi].get(e.key)), e.link]),
        );
    });
    $("sourceDialog").close();
  };
}
document.body.insertAdjacentHTML(
  "beforeend",
  '<dialog id="sourceDialog"><h2>Preview source-well paste</h2><p id="sourcePasteText"></p><div class="row"><button onclick="this.closest(\'dialog\').close()">Cancel</button><button id="confirmSource" class="primary">Add dispense links</button></div></dialog>',
);
function sourceMenu(e, w) {
  if (!r3.wellSelection.has(w)) {
    r3.wellSelection = new Set([w]);
    paintWellSelection();
  }
  state.well = w;
  $("activeWell").textContent = w;
  showMenu(e, [
    [
      "Use this well for painting",
      () => {
        setTool("paint");
        toast("Click or drag on target spots to paint.");
      },
    ],
    [productionMode === "volume" ? "Set volume for selected wells…" : "Set drop count for selected wells…",
      () => openDispenseEditor({ wells: new Set(r3.wellSelection) })],
    ["Copy selected wells’ dispense links", () => sourceCopy()],
    ["Cut selected wells’ dispense links", () => sourceCopy(true)],
    [
      "Paste wells here (add dispenses)…",
      () => sourcePaste(w),
      r3.clipboard?.kind !== "wells",
    ],
    [
      "Move selected wells’ links…",
      () => {
        sourceCopy();
        r3.wellMove = true;
        toast("Click the destination source well to preview the move.");
      },
    ],
    [
      "Delete selected wells’ links",
      () =>
        change("Delete selected source-well links", () =>
          scopeFields().forEach((fi) => {
            const f = fields[fi];
            for (const [k, s] of f) {
              const a = pack(
                links(s).filter((x) => !r3.wellSelection.has(x.well)),
              );
              if (a) f.set(k, a);
              else f.delete(k);
            }
          }),
        ),
    ],

    [
      "Clear well selection",
      () => {
        r3.wellSelection.clear();
        paintWellSelection();
      },
    ],
  ]);
}
// Spot hover only lights linked source wells. Well hover lights all matching target spots.
linkHover = (key) => {
  v2.hoverKey = key;
  v2.hoverWell = null;
  const wells = new Set(links(fields[state.field].get(key)).map((a) => a.well));
  document
    .querySelectorAll(".well")
    .forEach((b) => b.classList.toggle("linked", wells.has(b.dataset.well)));
  document
    .querySelectorAll("#assignmentRows .hovered")
    .forEach((r) => r.classList.remove("hovered"));
  document.querySelectorAll(".hover-temp").forEach((r) => r.remove());
  if (key) {
    let row = [...$("assignmentRows").children].find(
      (r) => r.dataset.key === key,
    );
    if (!row) {
      row = document.createElement("tr");
      row.className = "hover-temp";
      row.dataset.key = key;
      for (const t of [key, "—", "—"]) {
        const td = document.createElement("td");
        td.textContent = t;
        row.append(td);
      }
      $("assignmentRows").append(row);
      row.onclick = () => selectSpot(key);
    }
    row.classList.add("hovered");
    const box = $("tableScroll"),
      a = box.getBoundingClientRect(),
      b = row.getBoundingClientRect();
    if (b.top < a.top + 30 || b.bottom > a.bottom)
      box.scrollTop += b.top - a.top - box.clientHeight / 2;
    $("hover").textContent =
      `Spot ${key} · ${fmt(fields[state.field].get(key))} · total ${dropsAt(fields[state.field].get(key))} ${productionMode === "volume" ? "pL" : "drops"}`;
  }
  drawField();
};
const tableR2 = renderTable;
renderTable = () => {
  tableR2();
  for (const tr of $("assignmentRows").children) {
    const s = fields[state.field].get(tr.dataset.key);
    tr.children[1].textContent =
      links(s)
        .map((a) => a.well)
        .join(" + ") || "—";
    tr.children[2].textContent = s ? dropsAt(s) : "—";
    tr.title = fmt(s);
  }
};
// Redraw actual spot marks, with matching source colors and squares for >1 total drop.
drawField = () => {
  const g = geo(),
    z = +$("fieldZoom").value,
    ctx = canvas.getContext("2d");
  canvas.width = 56 + g.cols * z;
  canvas.height = 50 + g.rows * z;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.font = "9px sans-serif";
  ctx.textAlign = "center";
  ctx.fillStyle = "#58717e";
  for (let c = 1; c <= g.cols; c++)
    if (z >= 12 || c === 1 || c % 5 === 0)
      ctx.fillText(c, 40 + (c - 0.5) * z, 22);
  for (let r = 1; r <= g.rows; r++) {
    ctx.fillStyle = "#58717e";
    if (z >= 10 || r === 1 || r % 5 === 0)
      ctx.fillText(r, 23, 34 + (r - 0.5) * z + 3);
    for (let c = 1; c <= g.cols; c++) {
      const k = r + "/" + c,
        a = links(fields[state.field].get(k)),
        x = 40 + (c - 0.5) * z,
        y = 34 + (r - 0.5) * z;
      const colors = comparedSpots ? comparedSpots.get(k)?.map(({ layer }) => fileColor(layer))
        : [...new Set(a.map((link) => link.well))].map(color);
      drawSpotPie(ctx, x, y, z * 0.35, colors?.length ? colors : ["#e1eaf0"], !comparedSpots);
      if (comparedSpots) continue;
      if (r3.protected.has(state.field + ":" + k)) {
        ctx.strokeStyle = "#202c35";
        ctx.lineWidth = 1;
        ctx.strokeRect(x - z * 0.45, y - z * 0.45, z * 0.9, z * 0.9);
      }
      if (
        (v2.hoverWell && a.some((l) => l.well === v2.hoverWell)) ||
        r3.focus.some((f) => f.fi === state.field && f.key === k)
      ) {
        ctx.strokeStyle = "#eaa01c";
        ctx.lineWidth = 2;
        ctx.strokeRect(x - z / 2, y - z / 2, z, z);
      }
    }
  }
  $("spotSummary").textContent = "● 1 drop · ■ >1 total drops";
};
// Find source well or exact field spot without changing assignments.
document
  .querySelector(".field-actions")
  .insertAdjacentHTML(
    "afterend",
    '<div class="find-bar"><label for="findValue">Find</label> <input id="findValue" placeholder="1A1 or F2:10/12"><button id="findGo">Show</button><span class="sub">● 1 drop · ■ more than 1 drop · outlined = protected</span></div>',
  );
$("findGo").onclick = () => {
  const t = $("findValue").value.trim().toUpperCase(),
    m = t.match(/^(?:F(\d+):)?(\d+)\/(\d+)$/);
  if (m) {
    const fi = m[1] ? +m[1] - 1 : state.field,
      key = +m[2] + "/" + +m[3];
    if (
      !ids().includes(fi) ||
      +m[2] < 1 ||
      +m[2] > geo().rows ||
      +m[3] < 1 ||
      +m[3] > geo().cols
    )
      return toast("Position is outside the visible target.");
    selectField(fi);
    selectSpot(key, true);
    linkHover(key);
  } else {
    const well = /^[A-P]\d+$/.test(t) ? "1" + t : t;
    const f = fields.findIndex((f) =>
      [...f.values()].some((s) => links(s).some((a) => a.well === well)),
    );
    if (f < 0) return toast("No target spots linked to that well.");
    selectField(f);
    v2.hoverWell = well;
    drawField();
    toast("Highlighted " + well + " in Field " + (f + 1));
  }
};
// Randomize individual dispense links only among selected wells.
// Review calculations operate on the intended visible export, not on preview layers.
function intended() {
  return ids().flatMap((fi) =>
    [...fields[fi]]
      .filter(([k]) => inGrid(k))
      .map(([key, s]) => ({
        fi,
        key,
        links: links(s),
        total: dropsAt(s),
      })),
  );
}
function summarize(rows, mode = "drops") {
  const wells = new Map(),
    distribution = new Map();
  let maximum = 0, total = 0, dispenses = 0, multi = 0;
  for (const p of rows) {
    total += p.total;
    dispenses += p.links.length;
    if (mode === "drops") {
      maximum = Math.max(maximum, p.total);
      if (p.total > 1) multi++;
      distribution.set(p.total, (distribution.get(p.total) || 0) + 1);
    }
    for (const a of p.links) {
      if (!wells.has(a.well))
        wells.set(a.well, {
          well: a.well,
          positions: new Set(),
          drops: 0,
          dispenses: 0,
          fields: new Set(),
          slides: new Set(),
        });
      const w = wells.get(a.well);
      w.positions.add(p.fi + ":" + p.key);
      w.drops += Number(a.value);
      w.dispenses++;
      w.fields.add(p.fi + 1);
      w.slides.add(Math.floor(p.fi / 4) + 1);
    }
  }
  return {
    spots: rows.length,
    dispenses,
    volumePL: mode === "volume" ? total : null,
    drops: mode === "drops" ? total : null,
    multi: mode === "drops" ? multi : null,
    max: mode === "drops" ? maximum : null,
    wells: [...wells.values()].map((w) => ({
      well: w.well,
      spots: w.positions.size,
      dispenses: w.dispenses,
      volumePL: mode === "volume" ? w.drops : null,
      drops: mode === "drops" ? w.drops : null,
      fields: [...w.fields],
      slides: [...w.slides],
    })),
    distribution:
      mode === "drops" ? [...distribution].sort((a, b) => a[0] - b[0]) : [],
  };
}
function identical(positionsOnly = false) {
  const groups = new Map();
  for (const fi of ids()) {
    const signature = JSON.stringify(
      [...fields[fi]]
        .filter(([k]) => inGrid(k))
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, spot]) => positionsOnly ? key :
          [key, [...new Set(links(spot).map((link) => link.well))].sort()]),
    );
    if (!groups.has(signature)) groups.set(signature, []);
    groups.get(signature).push(fi + 1);
  }
  return [...groups.values()].filter((g) => g.length > 1);
}
function diffs() {
  const result = [];
  for (let fi = 0; fi < 16; fi++) {
    const old = new Map(r3.baseline.fields[fi]),
      now = fields[fi];
    for (const key of new Set([...old.keys(), ...now.keys()])) {
      const a = old.get(key),
        b = now.get(key);
      if (same(a, b)) continue;
      const aw = links(a).map((l) => l.well),
        bw = links(b).map((l) => l.well),
        av = links(a).map((l) => l.value),
        bv = links(b).map((l) => l.value);
      result.push({
        fi,
        key,
        type: !a
          ? "Added"
          : !b
            ? "Removed"
            : [
                aw.length < bw.length
                  ? "Added dispense links"
                  : aw.length > bw.length
                    ? "Removed dispense links"
                    : "",
                !same(aw, bw) ? "Source links" : "",
                !same(av, bv) ? "Dispensing values" : "",
              ]
                .filter(Boolean)
                .join(" + "),
        before: fmt(a),
        after: fmt(b),
      });
    }
  }
  if (!same(r3.baseline.geometry, geo()))
    result.push({
      fi: null,
      key: "geometry",
      type: "Geometry / placement",
      before: JSON.stringify(r3.baseline.geometry),
      after: JSON.stringify(geo()),
    });
  return result;
}
const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[c],
  );
function showRows(rows, title) {
  r3.focus = rows.map((p) => ({ fi: p.fi, key: p.key }));
  $("reviewInspectorTitle").textContent = title + ` (${rows.length} positions)`;
  $("reviewInspector").innerHTML = rows
    .slice(0, 300)
    .map(
      (p) =>
        `<tr><td><button data-inspect-field="${p.fi}" data-inspect-key="${esc(p.key)}">F${p.fi + 1} · ${esc(p.key)}</button></td><td>${esc(p.links ? p.links.map((a) => a.well + ": " + a.value).join(" + ") : p.before + " → " + p.after)}</td><td>${p.total ?? ""}</td></tr>`,
    )
    .join("");
  document.querySelectorAll("[data-inspect-field]").forEach(
    (b) =>
      (b.onclick = () => {
        selectField(+b.dataset.inspectField);
        setTab("field");
        selectSpot(b.dataset.inspectKey, true);
        drawField();
      }),
  );
  $("reviewInspectorTitle").scrollIntoView({ block: "nearest" });
}
$("fieldTab").insertAdjacentHTML(
  "afterend",
  '<button id="reviewTab" class="tab" role="tab" aria-controls="reviewView" aria-selected="false">Review</button>',
);
document
  .querySelector("main")
  .insertAdjacentHTML(
    "beforeend",
    `<section id="reviewView" role="tabpanel" aria-labelledby="reviewTab" hidden><div class="review-heading"><div><h2>Review the intended layout</h2><p>Uses the active file and selected export scope.</p></div><span id="reviewState" class="badge"></span><button id="runChecks" class="primary">Run checks</button></div><div id="metrics" class="metrics"></div><div class="review-grid"><div class="panel review-panel"><h3>Identical fields</h3><div id="identicalGroups"></div><p class="sub">Compares occupied positions with and without source wells.</p></div><div class="panel review-panel"><h3>Drops per spot</h3><div id="distribution"></div><p class="sub">Counts occupied positions by their total drops.</p></div></div><div class="panel review-panel"><h3>By slide and field</h3><table><thead><tr><th>Region</th><th>Assigned spots</th><th>Total drops</th><th>Multi-drop spots</th><th>Source wells</th></tr></thead><tbody id="regionTotals"></tbody></table></div><div class="panel review-panel"><h3>Source wells</h3><div class="table-scroll"><table><thead><tr><th>Plate / well</th><th>Linked spots</th><th>Drops</th><th>Fields</th><th>Slides</th></tr></thead><tbody id="wellTotals"></tbody></table></div></div><div class="panel review-panel"><h3 id="reviewInspectorTitle">Inspect a total, source well, or finding</h3><p class="sub">Click a position to open Field. Up to 300 positions shown; all matching positions are highlighted in the field.</p><div class="table-scroll"><table><thead><tr><th>Position</th><th>Dispense links / change</th><th>Total drops</th></tr></thead><tbody id="reviewInspector"></tbody></table></div></div><div class="panel review-panel"><h3>Changes</h3><div class="row"><span id="baselineLabel">Compared with original sample</span><button id="saveCheckpoint">Use current layout as checkpoint</button><button id="useOriginal">Compare with original</button></div><div id="changeSummary"></div><div class="table-scroll"><table><thead><tr><th>Location</th><th>Change</th><th>Before</th><th>After</th></tr></thead><tbody id="changeRows"></tbody></table></div></div><div class="panel review-panel"><h3>Checks before export</h3><p>Run structural checks before exporting the layout.</p><div id="findings"></div><label>Reason for accepting an experiment warning <input id="acceptReason" placeholder="Required for warning acceptance"></label></div><div class="panel review-panel"><h3>Action history</h3><ol id="actionHistory"></ol></div><div class="panel review-panel"><h3>Save project and review record</h3><p>Project JSON saves the editable session, including all loaded files and edit history.</p><div class="row"><button id="saveProject">Save editable project</button><label>Open project <input id="openProject" type="file" accept=".json"></label><button id="saveReview">Download review record</button><button disabled>Export .fld · preview</button></div></div></section>`,
  );
setTab = (t) => {
  state.tab = t;
  for (const n of ["target", "field", "review"]) {
    $(n + "View").hidden = n !== t;
    $(n + "Tab").classList.toggle("active", n === t);
    $(n + "Tab").setAttribute("aria-selected", String(n === t));
  }
  window.scrollTo(0, 0);
  if (t === "review") renderReview();
  else if (t === "field") {
    renderField();
    requestAnimationFrame(fitField);
  } else renderTarget();
  updateStatus();
};
$("reviewTab").onclick = () => setTab("review");
refresh = () => {
  renderField();
  renderTarget();
  updateStatus();
  if (state.tab === "review") renderReview();
};
function formatReviewAmount(value) {
  return value.toLocaleString(undefined, { maximumSignificantDigits: 15 });
}
function renderReview() {
  const rows = intended(),
    s = summarize(rows),
    d = diffs();
  const volume = productionMode === "volume";
  $("metrics").innerHTML = [
    ["Occupied spots", s.spots, "all"],
    [volume ? "Total volume (pL)" : "Total drops", formatReviewAmount(s.volumePL ?? s.drops), "all"],
    ["Dispense links", s.dispenses, "all"],
    ["Source wells used", s.wells.length, "all"],
  ]
    .map(
      ([label, value, id]) =>
        `<button data-metric="${id}"><strong>${value}</strong><span>${label}</span></button>`,
    )
    .join("");
  document.querySelectorAll("[data-metric]").forEach(
    (b) =>
      (b.onclick = () =>
        showRows(
          rows.filter((p) =>
            b.dataset.metric === "multi"
              ? p.total > 1
              : b.dataset.metric === "max"
                ? p.total === s.max
                : true,
          ),
          b.innerText,
        )),
  );
  $("distribution").innerHTML = s.distribution
    .map(
      ([n, count]) =>
        `<button data-drop="${n}" class="distribution">${n} drop${n === 1 ? "" : "s"}: <b>${count} spots</b></button>`,
    )
    .join("");
  document.querySelectorAll("[data-drop]").forEach(
    (b) =>
      (b.onclick = () =>
        showRows(
          rows.filter((p) => p.total === +b.dataset.drop),
          b.textContent,
        )),
  );
  $("identicalGroups").replaceChildren(...[false, true].map((positionsOnly) => {
    const section = document.createElement("section");
    const title = document.createElement("h4");
    title.textContent = positionsOnly ? "Same occupied positions" : "Same occupied positions and source wells";
    section.append(title);
    const groups = identical(positionsOnly);
    section.append(groups.length ? groups.map((group) =>
      "Fields " + group.map((n) => nativeNumber(n - 1)).join(", ")).join("\n") : "No matching fields.");
    return section;
  }));
  $("identicalGroups").style.whiteSpace = "pre-wrap";
  $("distribution").closest(".review-panel").hidden = volume;
  for (const id of ["regionTotals", "wellTotals"]) {
    const headings = $(id).closest("table").querySelectorAll("th");
    headings[2].textContent = volume ? "Total volume (pL)" : "Total drops";
    if (id === "regionTotals") headings[3].textContent = "Dispense links";
  }
  const regions = [];
  for (let slide = 0; slide < geo().slideCount; slide++) {
    regions.push({
      name: "Slide " + (slide + 1),
      rows: rows.filter((p) => Math.floor(p.fi / 4) === slide),
    });
    for (const fi of ids().filter((i) => Math.floor(i / 4) === slide))
      regions.push({
        name: "↳ Field " + (fi + 1),
        rows: rows.filter((p) => p.fi === fi),
      });
  }
  $("regionTotals").innerHTML = regions
    .map((r, i) => {
      const t = summarize(r.rows);
      return `<tr><td><button data-region="${i}">${r.name}</button></td><td>${t.spots}</td><td>${formatReviewAmount(t.volumePL ?? t.drops)}</td><td>${t.dispenses}</td><td>${t.wells.length}</td></tr>`;
    })
    .join("");
  document
    .querySelectorAll("[data-region]")
    .forEach(
      (b) =>
        (b.onclick = () =>
          showRows(
            regions[+b.dataset.region].rows,
            regions[+b.dataset.region].name,
          )),
    );
  $("wellTotals").innerHTML = s.wells
    .map((w) => {
      const c = wellCoord(w.well);
      return `<tr><td><button data-review-well="${esc(w.well)}" >Plate ${c?.p ?? "?"} · ${esc(w.well.replace(/^\d+/, ""))}</button></td><td>${w.spots}</td><td>${formatReviewAmount(w.volumePL ?? w.drops)}</td><td>${w.fields.map((n) => nativeNumber(n - 1)).join(", ")}</td><td>${w.slides.join(", ")}</td></tr>`;
    })
    .join("");
  document.querySelectorAll("[data-review-well]").forEach((button) => {
    const well = button.dataset.reviewWell;
    button.style.borderLeft = "5px solid " + color(well);
    button.onclick = () => showRows(
      rows.filter((p) => p.links.some((a) => a.well === well)), well,
    );
  });
  const counts = new Map();
  for (const x of d) {
    const label =
      x.fi == null
        ? "Geometry"
        : `Slide ${Math.floor(x.fi / 4) + 1} / Field ${x.fi + 1}`;
    counts.set(label, (counts.get(label) || 0) + 1);
  }
  $("changeSummary").textContent =
    [...counts].map(([k, n]) => `${k}: ${n} changed positions`).join(" · ") ||
    "No changes from the comparison layout.";
  $("changeRows").innerHTML = d
    .slice(0, 1000)
    .map(
      (x, i) =>
        `<tr><td><button data-diff="${i}">${x.fi == null ? "Geometry" : `F${x.fi + 1}: ${x.key}`}</button></td><td>${esc(x.type)}</td><td>${esc(x.before)}</td><td>${esc(x.after)}</td></tr>`,
    )
    .join("");
  document.querySelectorAll("[data-diff]").forEach(
    (b) =>
      (b.onclick = () => {
        const x = d[+b.dataset.diff];
        if (x.fi == null) {
          $("reviewInspectorTitle").textContent = "Geometry change";
          $("reviewInspector").textContent = x.before + " → " + x.after;
        } else showRows([x], "Changed position");
      }),
  );
  renderFindings();
}
$("saveCheckpoint").onclick = () => {
  r3.baseline = clone(snapshot());
  $("baselineLabel").textContent = "Compared with saved checkpoint";
  scheduleRecovery();
  renderReview();
};
$("useOriginal").onclick = () => {
  r3.baseline = clone(originalSnapshot);
  $("baselineLabel").textContent = "Compared with original sample";
  renderReview();
};
$("runChecks").onclick = () => {
  r3.findings = checks();
  r3.reviewRevision = r3.revision;
  renderFindings();
  updateStatus();
};
function renderFindings() {
  const stale = r3.reviewRevision !== r3.revision;
  const blocked = r3.findings.some((f) => f.severity === "blocked");
  $("reviewState").textContent = stale
    ? "Needs review · out of date"
    : blocked
      ? "Export blocked"
      : "Needs review";
  $("findings").replaceChildren(
    ...r3.findings.slice(0, 300).map((f) => {
      const div = document.createElement("div");
      div.className = "finding " + f.severity;
      const p = document.createElement("p");
      p.textContent = (stale ? "OUT OF DATE · " : "") + f.message;
      div.append(p);
      const b = document.createElement("button");
      b.textContent = "Show me";
      b.onclick = () => {
        if (f.rows.length) showRows(f.rows, f.message);
        else {
          $("reviewInspectorTitle").textContent = f.message;
          $("reviewInspector").replaceChildren();
        }
      };
      div.append(b);
      if (f.severity === "warning") {
        const accepted = r3.accepted.find(
          (a) => a.id === f.id && a.revision === r3.revision,
        );
        const accept = document.createElement("button");
        accept.textContent = accepted
          ? "Accepted: " + accepted.reason
          : "Accept with reason";
        accept.disabled = !!accepted || stale;
        accept.onclick = () => {
          const reason = $("acceptReason").value.trim();
          if (!reason)
            return toast("Enter a reason before accepting this warning.");
          r3.accepted.push({ id: f.id, revision: r3.revision, reason });
          renderFindings();
        };
        div.append(accept);
      }
      return div;
    }),
  );
  if (r3.findings.length > 300) {
    const summary = document.createElement("p");
    summary.textContent = `Showing 300 of ${r3.findings.length.toLocaleString()} findings. Export the review record to see all findings.`;
    $("findings").append(summary);
  }
  if (!r3.findings.length)
    $("findings").textContent =
      "Run checks to inspect geometry, source wells, drop entries, and volume uniformity within each target field.";
}
function downloadJSON(name, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: "application/json",
    }),
    url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
// Selection is the default. Painting is explicit from the Paint button or well menu.

document.addEventListener(
  "keydown",
  (e) => {
    if (
      ["INPUT", "TEXTAREA", "SELECT"].includes(
        document.activeElement.tagName,
      ) ||
      !(e.metaKey || e.ctrlKey) ||
      !["c", "x", "v"].includes(e.key.toLowerCase())
    )
      return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const key = e.key.toLowerCase();
    if (document.activeElement.closest("#plate")) {
      if (key === "v") sourcePaste(state.well);
      else sourceCopy(key === "x");
    } else if (state.tab === "target") {
      if (key === "v") targetPaste(r3.clipboard?.kind);
      else targetCopy("field", key === "x");
    } else if (state.tab === "field") {
      if (key === "v" && r3.clipboard?.kind === "spots" && state.selected) {
        const [r, c] = keyParts(state.selected);
        putRect(r3.clipboard, r, c);
      } else if (key !== "v") spotCopy(key === "x");
    }
  },
  true,
);

const targetV3 = renderTarget;
renderTarget = () => {
  targetV3();
  for (const b of document.querySelectorAll(".field-tile")) {
    const fi = +b.dataset.field,
      t = b.querySelector("canvas"),
      ctx = t.getContext("2d"),
      g = geo(),
      dx = t.width / g.cols,
      dy = t.height / g.rows;
    ctx.fillStyle = "#e4eff5";
    ctx.fillRect(0, 0, t.width, t.height);
    const spots = targetComparisonSpots?.get(fi);
    if (spots) {
      for (const [key, members] of spots) {
        const [r, c] = keyParts(key);
        drawSpotPie(ctx, (c - 0.5) * dx, (r - 0.5) * dy, Math.max(.65, Math.min(dx, dy) * .43),
          members.map(({ layer }) => fileColor(layer)));
      }
    } else for (const [key, spot] of visibleSpots(fields[fi])) {
      const [r, c] = keyParts(key);
      drawSpotPie(ctx, (c - 0.5) * dx, (r - 0.5) * dy,
        Math.max(.65, Math.min(dx, dy) * .43), [...new Set(links(spot).map((link) => link.well))].map(color), true);
    }

  }
};
$("plate").addEventListener(
  "pointerover",
  (e) => {
    const b = e.target.closest("[data-well]");
    if (!b) return;
    e.stopImmediatePropagation();
    v2.hoverKey = null;
    v2.hoverWell = b.dataset.well;
    drawField();
    $("hover").textContent =
      v2.hoverWell +
      " · " +
      visibleSpots(fields[state.field]).filter(([, s]) =>
        links(s).some((a) => a.well === v2.hoverWell),
      ).length +
      " linked positions";
  },
  true,
);
setTool("select");
r3.wellSelection.add(state.well);
refresh();

function drawSpotPie(ctx, x, y, radius, colors, limitWells = false) {
  const palette = limitWells && colors.length > 10
    ? ["#d53843", "#ef861f", "#e4bd18", "#32a455", "#338edf", "#7951c4"] : colors;
  for (const [i, fill] of palette.entries()) {
    const start = -Math.PI / 2 + 2 * Math.PI * i / palette.length;
    ctx.beginPath();
    if (palette.length > 1) ctx.moveTo(x, y);
    ctx.arc(x, y, radius, start, start + 2 * Math.PI / palette.length);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }
}
