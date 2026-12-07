// Field interaction: selection, clipboard, and source-to-target hover linking.
const v2 = {
  plate: 384,
  rect: null,
  drag: null,
  clip: null,
  hoverWell: null,
  hoverKey: null,
};
const copyMap = (f) => new Map([...f].map(([k, v]) => [k, { ...v }]));
function checkpoint() {
  state.history.push({ multi: fields.map(copyMap) });
  if (state.history.length > 50) state.history.shift();
}
function refresh() {
  renderField();
  renderTarget();
  updateStatus();
}
const undoV1 = undo;
undo = () => {
  const h = state.history.at(-1);
  if (h?.multi) {
    state.history.pop();
    h.multi.forEach((f, i) => (fields[i] = copyMap(f)));
    v2.rect = null;
    refresh();
    toast("Undid operation.");
  } else undoV1();
};
$("undo").onclick = () => undo();
const targetBar = document.querySelector(".target-bar");
targetBar.insertAdjacentHTML(
  "afterend",
  `<div class="clipboard-bar"><label>Work with <select id="targetScope"><option value="field">Selected field</option><option value="slide">Selected slide (4 fields)</option></select></label><button id="copyTarget">Copy</button><button id="cutTarget">Cut</button><button id="pasteTarget">Paste</button><span id="clipboardStatus" class="sub">Clipboard empty</span><span class="sub">Paste replaces destination assignments. Undo restores them.</span></div>`,
);
const targetRenderV1 = renderTarget;
renderTarget = () => {
  targetRenderV1();
  document.querySelectorAll(".slide-label").forEach((el, i) => {
    el.tabIndex = 0;
    el.role = "button";
    el.title = "Select slide " + (i + 1);
    el.classList.toggle("chosen", Math.floor(state.field / 4) === i);
    el.onclick = () => {
      selectField(i * 4);
      $("targetScope").value = "slide";
    };
    el.onkeydown = (e) => {
      if (e.key === "Enter") el.click();
    };
  });
};
$("fitTarget").textContent = "Fit width";
$("fitTarget").title = "Fit slide width to the page";
$("fitTarget").onclick = () => {
  $("targetZoom").value = 100;
  renderTarget();
};
function targetClipboard(action) {
  const scope = $("targetScope").value;
  const list =
    scope === "slide"
      ? Array.from({ length: 4 }, (_, i) => Math.floor(state.field / 4) * 4 + i)
      : [state.field];
  if (action === "paste") {
    if (!v2.clip || v2.clip.kind !== scope) {
      toast(`Copy a ${scope} first.`);
      return;
    }
    checkpoint();
    list.forEach((id, i) => (fields[id] = copyMap(v2.clip.data[i])));
    refresh();
    toast(`Pasted ${scope} assignments.`);
    return;
  }
  v2.clip = { kind: scope, data: list.map((i) => copyMap(fields[i])) };
  if (action === "cut") {
    checkpoint();
    list.forEach((i) => fields[i].clear());
    refresh();
  }
  $("clipboardStatus").textContent =
    `${scope === "slide" ? "Slide " + (Math.floor(state.field / 4) + 1) : "Field " + (state.field + 1)} ${action === "cut" ? "cut" : "copied"}`;
  toast("Select a destination, then Paste. Geometry stays shared.");
}
for (const a of ["copy", "cut", "paste"])
  $(a + "Target").onclick = () => targetClipboard(a);
document.querySelector(".panel-title .muted").innerHTML =
  `<label>Plate <select id="plateSize" aria-label="Source plate size"><option value="384">384 wells</option><option value="96">96 wells</option></select></label>`;
const renderPlateV1 = renderPlate;
renderPlate = () => {
  renderPlateV1();
  const letters = v2.plate === 96 ? 8 : 16,
    nums = v2.plate === 96 ? 12 : 24;
  for (const el of [...$("plate").children]) {
    const w = el.dataset.well;
    if (w) {
      const m = w.match(/^1([A-P])(\d+)$/);
      if (m[1].charCodeAt(0) - 65 >= letters || +m[2] > nums) el.remove();
    } else if (
      (/^[A-P]$/.test(el.textContent) &&
        el.textContent.charCodeAt(0) - 65 >= letters) ||
      (/^\d+$/.test(el.textContent) && +el.textContent > nums)
    )
      el.remove();
  }
  $("plate").style.gridTemplateColumns =
    `19px repeat(${letters},minmax(0,1fr))`;
  $("plate").setAttribute("aria-label", v2.plate + "-well source plate");
  document.querySelector(".plate-label").textContent =
    `Plate 1 · A–${letters === 8 ? "H" : "P"} across, 1–${nums} down`;
  const out = [...fields[state.field].values()].filter(
    (s) => !wellOnPlate(s.well),
  ).length;
  $("plateNotice").textContent = out
    ? `${out} assignments use wells outside this plate format. They are retained.`
    : "";
};
function wellOnPlate(w) {
  const m = w.match(/^1([A-P])(\d+)$/);
  return (
    m &&
    m[1].charCodeAt(0) - 65 < (v2.plate === 96 ? 8 : 16) &&
    +m[2] >= 1 && +m[2] <= (v2.plate === 96 ? 12 : 24)
  );
}
document
  .querySelector(".plate-key")
  .insertAdjacentHTML(
    "afterend",
    '<p id="plateNotice" class="value-note"></p>',
  );
$("plateSize").onchange = (e) => {
  v2.plate = +e.target.value;
  syncSourceWellSelection();
  v2.hoverWell = null;
  renderField();
};
document
  .querySelector(".field-actions")
  .insertAdjacentHTML(
    "afterend",
    `<div class="clipboard-bar"><button id="copySpots">Copy selection</button><button id="cutSpots">Cut</button><button id="pasteSpots">Paste here</button><button id="clearSelection">Clear selection</button><span id="selectionStatus" class="sub">Select: drag a rectangle; drag inside it to move.</span></div>`,
  );
$("selectTool").textContent = "↖ Select / move";
document.querySelector("#fieldView > .instructions").textContent =
  "Select / move: drag to select a rectangle, then drag inside it to move. Copy or cut, click a destination spot, and paste. Paste replaces the destination rectangle, including empty spots. Hover links the grid, source plate, and position table. All edits have undo.";
function rect(a, b) {
  return {
    r: Math.min(a.row, b.row),
    c: Math.min(a.col, b.col),
    h: Math.abs(a.row - b.row) + 1,
    w: Math.abs(a.col - b.col) + 1,
  };
}
function inside(h, r = v2.rect) {
  return (
    r &&
    h &&
    h.row >= r.r &&
    h.row < r.r + r.h &&
    h.col >= r.c &&
    h.col < r.c + r.w
  );
}
function rectPayload(r) {
  const data = [];
  for (let y = 0; y < r.h; y++)
    for (let x = 0; x < r.w; x++) {
      const s = fields[state.field].get(r.r + y + "/" + (r.c + x));
      data.push([y, x, s ? { ...s } : null]);
    }
  return { kind: "spots", h: r.h, w: r.w, data };
}
function clearRect(r) {
  for (let y = 0; y < r.h; y++)
    for (let x = 0; x < r.w; x++)
      fields[state.field].delete(r.r + y + "/" + (r.c + x));
}
function putRect(payload, row, col, moveFrom = null) {
  const g = geo();
  if (
    row < 1 ||
    col < 1 ||
    row + payload.h - 1 > g.rows ||
    col + payload.w - 1 > g.cols
  ) {
    toast("The whole selection must fit inside the field.");
    return false;
  }
  checkpoint();
  if (moveFrom) clearRect(moveFrom);
  for (const [y, x, s] of payload.data) {
    const key = row + y + "/" + (col + x);
    if (s) fields[state.field].set(key, { ...s });
    else fields[state.field].delete(key);
  }
  v2.rect = { r: row, c: col, h: payload.h, w: payload.w };
  state.selected = row + "/" + col;
  refresh();
  return true;
}
function spotsClipboard(action) {
  if (action === "paste") {
    if (v2.clip?.kind !== "spots" || !state.selected) {
      toast("Copy spots, then select a destination spot.");
      return;
    }
    const [r, c] = keyParts(state.selected);
    putRect(v2.clip, r, c);
    return;
  }
  if (!v2.rect) {
    toast("Use Select / move to select spots first.");
    return;
  }
  v2.clip = rectPayload(v2.rect);
  $("clipboardStatus").textContent =
    `${v2.rect.h} × ${v2.rect.w} spots ${action === "cut" ? "cut" : "copied"}`;
  if (action === "cut") {
    checkpoint();
    clearRect(v2.rect);
    refresh();
  }
  toast("Click a destination spot, then Paste here.");
}
for (const a of ["copy", "cut", "paste"])
  $(a + "Spots").onclick = () => spotsClipboard(a);
$("clearSelection").onclick = () => {
  v2.rect = null;
  state.selected = null;
  drawField();
};
const drawV1 = drawField;
drawField = () => {
  drawV1();
  const ctx = canvas.getContext("2d"),
    z = +$("fieldZoom").value;
  if (v2.hoverWell) {
    ctx.strokeStyle = "#f3a526";
    ctx.lineWidth = 2;
    for (const [k, s] of visibleSpots(fields[state.field]))
      if (s.well === v2.hoverWell) {
        const [r, c] = keyParts(k);
        ctx.beginPath();
        ctx.arc(
          40 + (c - 0.5) * z,
          34 + (r - 0.5) * z,
          z * 0.45,
          0,
          Math.PI * 2,
        );
        ctx.stroke();
      }
  }
  const r = v2.rect;
  if (r) {
    ctx.fillStyle = "#2585c027";
    ctx.fillRect(40 + (r.c - 1) * z, 34 + (r.r - 1) * z, r.w * z, r.h * z);
    ctx.strokeStyle =
      v2.drag?.move && windowMoveIssue(r.r, r.c, v2.drag.source)
        ? "#cf4141"
        : "#176ea5";
    ctx.lineWidth = 2;
    ctx.strokeRect(40 + (r.c - 1) * z, 34 + (r.r - 1) * z, r.w * z, r.h * z);
  }
  $("selectionStatus").textContent = r
    ? `${r.h} rows × ${r.w} columns selected · drag inside to move`
    : "Select: drag a rectangle; drag inside it to move.";
};
const selectFieldV1 = selectField;
selectField = (i) => {
  v2.rect = null;
  v2.hoverWell = null;
  v2.hoverKey = null;
  selectFieldV1(i);
};
const selectSpotV1 = selectSpot;
selectSpot = (key, scroll = false) => {
  const [r, c] = keyParts(key);
  v2.rect = { r, c, h: 1, w: 1 };
  selectSpotV1(key, scroll);
};
function linkHover(key) {
  if (v2.hoverKey === key) return;
  v2.hoverKey = key;
  v2.hoverWell = key ? fields[state.field].get(key)?.well || null : null;
  document
    .querySelectorAll(".well")
    .forEach((b) =>
      b.classList.toggle("linked", b.dataset.well === v2.hoverWell),
    );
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
      for (const v of [key, "—", "—"]) {
        const td = document.createElement("td");
        td.textContent = v;
        row.append(td);
      }
      const [r, c] = keyParts(key);
      const next = [...$("assignmentRows").children].find((el) => {
        const [rr, cc] = keyParts(el.dataset.key);
        return rr > r || (rr === r && cc > c);
      });
      $("assignmentRows").insertBefore(row, next || null);
      row.onclick = () => selectSpot(key);
    }
    row.classList.add("hovered");
    const area = $("tableScroll"),
      rr = row.getBoundingClientRect(),
      ar = area.getBoundingClientRect();
    if (rr.top < ar.top + 30 || rr.bottom > ar.bottom)
      area.scrollTop += rr.top - ar.top - area.clientHeight / 2;
  }
  drawField();
}
$("plate").addEventListener("pointerover", (e) => {
  const b = e.target.closest("[data-well]");
  if (!b) return;
  v2.hoverKey = null;
  v2.hoverWell = b.dataset.well;
  drawField();
  $("hover").textContent =
    `${v2.hoverWell} · ${visibleSpots(fields[state.field]).filter(([, s]) => s.well === v2.hoverWell).length} matching spots in this field`;
});
$("plate").addEventListener("pointerleave", () => {
  v2.hoverWell = null;
  drawField();
});
const downV1 = canvas.onpointerdown,
  moveV1 = canvas.onpointermove,
  upV1 = canvas.onpointerup;
canvas.onpointerdown = (e) => {
  if (state.tool !== "select") {
    v2.rect = null;
    downV1(e);
    return;
  }
  if (e.button !== 0) return;
  const h = hit(e);
  if (!h) return;
  e.preventDefault();
  canvas.setPointerCapture(e.pointerId);
  v2.drag = {
    start: h,
    last: h,
    move: inside(h),
    source: v2.rect ? { ...v2.rect } : null,
    payload: v2.rect ? rectPayload(v2.rect) : null,
  };
  if (!v2.drag.move) v2.rect = rect(h, h);
  state.selected = h.key;
  drawField();
};
canvas.onpointermove = (e) => {
  const h = hit(e);
  if (v2.drag && h) {
    const d = v2.drag;
    d.last = h;
    v2.rect = d.move
      ? {
          ...d.source,
          r: d.source.r + h.row - d.start.row,
          c: d.source.c + h.col - d.start.col,
        }
      : rect(d.start, h);
    drawField();
    return;
  }
  moveV1(e);
  if (!state.gesture) linkHover(h?.key || null);
};
canvas.onpointerup = (e) => {
  if (!v2.drag) {
    upV1(e);
    return;
  }
  const d = v2.drag;
  v2.drag = null;
  if (d.move && (d.last.row !== d.start.row || d.last.col !== d.start.col)) {
    if (!hit(e) || !moveWindow(d.payload, v2.rect.r, v2.rect.c, d.source)) {
      v2.rect = d.source;
      if (!hit(e)) toast("Move cancelled: release inside the field.");
    }
  } else if (d.move) {
    v2.rect = rect(d.start, d.start);
    state.selected = d.start.key;
  }
  drawField();
};
canvas.onpointercancel = () => {
  if (v2.drag) {
    v2.rect = v2.drag.source;
    v2.drag = null;
    drawField();
  } else finishStroke();
};
canvas.onlostpointercapture = () => {
  if (v2.drag) {
    v2.rect = v2.drag.source;
    v2.drag = null;
    drawField();
  } else finishStroke();
};
canvas.onpointerleave = () => {
  if (!v2.drag && !state.gesture) linkHover(null);
};
document.addEventListener("keydown", (e) => {
  if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName))
    return;
  if (
    (e.metaKey || e.ctrlKey) &&
    ["c", "x", "v"].includes(e.key.toLowerCase())
  ) {
    e.preventDefault();
    const a = { c: "copy", x: "cut", v: "paste" }[e.key.toLowerCase()];
    state.tab === "target" ? targetClipboard(a) : spotsClipboard(a);
  }
  if (e.key === "Escape") {
    v2.rect = null;
    drawField();
  }
});
refresh();
