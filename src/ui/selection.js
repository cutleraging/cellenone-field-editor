/* Selection owns exact keys, independently of its bounding window. Blank cells in
   a multi-position window are never promoted to dispense assignments. */
const selection = {
  field: state.field,
  keys: new Set(),
  gesture: null,
  wellGesture: null,
};
function setSpotSelection(keys, window = null) {
  state.spotWindow = window;
  selection.field = state.field;
  selection.keys = new Set(keys);
  let top = Infinity, left = Infinity, bottom = 0, right = 0;
  for (const key of selection.keys) {
    const [row, col] = keyParts(key);
    top = Math.min(top, row);
    left = Math.min(left, col);
    bottom = Math.max(bottom, row);
    right = Math.max(right, col);
  }
  v2.rect = selection.keys.size
    ? { r: top, c: left, h: bottom - top + 1, w: right - left + 1 }
    : null;
  drawField();
}
selectedKeys = () =>
  selection.field === state.field ? [...selection.keys] : [];
const fieldBeforeExactSelection = selectField;
selectField = (i) => {
  selection.keys.clear();
  state.spotWindow = null;
  selection.field = i;
  fieldBeforeExactSelection(i);
};
const spotBeforeExactSelection = selectSpot;
selectSpot = (key, scroll = false) => {
  selection.keys = new Set([key]);
  state.spotWindow = null;
  selection.field = state.field;
  spotBeforeExactSelection(key, scroll);
};
rectPayload = (r) => ({
  kind: "spots",
  h: r.h,
  w: r.w,
  data: selectedKeys().map((key) => {
    const [y, x] = keyParts(key);
    return [
      y - r.r,
      x - r.c,
      fields[state.field].has(key) ? clone(fields[state.field].get(key)) : null,
    ];
  }),
});
moveWindow = (payload, row, col, from) => {
  const sourceKeys = payload.data.map(
      ([y, x]) => from.r + y + "/" + (from.c + x),
    ),
    dest = payload.data.map(([y, x, value]) => ({
      key: row + y + "/" + (col + x),
      row: row + y,
      col: col + x,
      value,
    })),
    g = geo();
  if (
    dest.some((p) => p.row < 1 || p.col < 1 || p.row > g.rows || p.col > g.cols)
  ) {
    toast("Move cancelled: selection must fit in the field.");
    return false;
  }
  if (
    dest.some(
      (p) => fields[state.field].has(p.key) && !sourceKeys.includes(p.key),
    )
  ) {
    toast("Move blocked: destination contains another spot.");
    return false;
  }
  if (
    [...sourceKeys, ...dest.map((p) => p.key)].some((k) =>
      r3.protected.has(state.field + ":" + k),
    )
  ) {
    toast("Move blocked: selection includes protected positions.");
    return false;
  }
  change("Move selected spots", () => {
    sourceKeys.forEach((k) => fields[state.field].delete(k));
    dest.forEach((p) => {
      if (p.value) fields[state.field].set(p.key, clone(p.value));
    });
    selection.keys = new Set(dest.map((p) => p.key));
    selection.field = state.field;
    v2.rect = { r: row, c: col, h: payload.h, w: payload.w };
    if (state.spotWindow) {
      state.spotWindow = { ...state.spotWindow,
        r: state.spotWindow.r + row - from.r,
        c: state.spotWindow.c + col - from.c };
    }
    state.selected = dest[0]?.key || null;
  });
  return true;
};
const paintDown = canvas.onpointerdown,
  paintMove = canvas.onpointermove,
  paintUp = canvas.onpointerup;
const paintSingle = applySpot;
applySpot = (h) => {
  if (state.tool === "paint") {
    const wells = [...r3.wellSelection];
    fields[state.field].set(
      h.key,
      pack(
        (wells.length ? wells : [state.well]).map((well) => ({
          well,
          value: String($("drops").value),
        })),
      ),
    );
    state.selected = h.key;
  } else paintSingle(h);
};
canvas.onpointerdown = (e) => {
  if (state.tool !== "select") {
    selection.keys.clear();
    state.spotWindow = null;
    paintDown(e);
    return;
  }
  if (e.button !== 0) return;
  const h = hit(e);
  if (!h) return;
  if (r3.move) {
    paintDown(e);
    return;
  }
  e.preventDefault();
  canvas.setPointerCapture(e.pointerId);
  const existing = selectedKeys(),
    moving = !e.shiftKey && existing.includes(h.key);
  selection.gesture = {
    start: h,
    last: h,
    add: e.shiftKey,
    prior: e.shiftKey ? existing : [],
    moving,
    source: v2.rect ? { ...v2.rect } : null,
    payload: moving ? rectPayload(v2.rect) : null,
  };
  if (!moving) setSpotSelection([...selection.gesture.prior, h.key]);
  state.selected = h.key;
};
canvas.onpointermove = (e) => {
  const h = hit(e),
    d = selection.gesture;
  if (!d) {
    paintMove(e);
    return;
  }
  if (!h) return;
  d.last = h;
  if (d.moving) {
    v2.rect = {
      ...d.source,
      r: d.source.r + h.row - d.start.row,
      c: d.source.c + h.col - d.start.col,
    };
    drawField();
    return;
  }
  const box = rect(d.start, h),
    keys = [];
  for (const key of fields[state.field].keys()) {
    const [row, col] = keyParts(key);
    if (inside({ row, col }, box)) keys.push(key);
  }
  if (box.h === 1 && box.w === 1) keys.push(h.key);
  setSpotSelection([...d.prior, ...keys], box.h > 1 || box.w > 1 ? box : null);
};
canvas.onpointerup = (e) => {
  const d = selection.gesture;
  if (!d) {
    paintUp(e);
    return;
  }
  selection.gesture = null;
  if (d.moving && (d.last.row !== d.start.row || d.last.col !== d.start.col)) {
    if (!hit(e) || !moveWindow(d.payload, v2.rect.r, v2.rect.c, d.source))
      v2.rect = d.source;
  } else if (d.moving) setSpotSelection([d.start.key]);
  drawField();
};
canvas.onpointercancel = canvas.onlostpointercapture = () => {
  if (selection.gesture) {
    const d = selection.gesture;
    selection.gesture = null;
    if (d.moving) v2.rect = d.source;
    drawField();
  } else finishStroke();
};
const exactMenu = spotMenu;
canvas.oncontextmenu = (e) => {
  const h = hit(e);
  if (!h) return;
  if (!selectedKeys().includes(h.key)) setSpotSelection([h.key]);
  state.selected = h.key;
  exactMenu(e);
};
const drawBeforeExactSelection = drawField;
drawField = () => {
  drawBeforeExactSelection();
  const z = +$("fieldZoom").value,
    ctx = canvas.getContext("2d");
  ctx.strokeStyle = "#124d7c";
  ctx.fillStyle = "#2585c035";
  ctx.lineWidth = 1.5;
  const gesture = selection.gesture;
  const dr = gesture?.moving ? v2.rect.r - gesture.source.r : 0;
  const dc = gesture?.moving ? v2.rect.c - gesture.source.c : 0;
  const window = comparedSpots ? null : state.spotWindow;
  if (window) {
    const x = 40 + (window.c + dc - 1) * z;
    const y = 34 + (window.r + dr - 1) * z;
    ctx.fillRect(x, y, window.w * z, window.h * z);
    ctx.strokeRect(x, y, window.w * z, window.h * z);
  }
  for (const key of comparedSpots ? [] : selectedKeys()) {
    const [row, col] = keyParts(key);
    if (window && inside({ row, col }, window)) continue;
    const x = 40 + (col + dc - 1) * z + 0.5;
    const y = 34 + (row + dr - 1) * z + 0.5;
    ctx.fillRect(x, y, z - 1, z - 1);
    ctx.strokeRect(x, y, z - 1, z - 1);
  }
  $("activeWell").textContent = r3.wellSelection.size > 1
    ? r3.wellSelection.size + " source wells" : [...r3.wellSelection][0] || state.well;
};
$("clearSelection").onclick = () => {
  selection.keys.clear();
  state.spotWindow = null;
  v2.rect = null;
  state.selected = null;
  drawField();
};
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    selection.keys.clear();
    state.spotWindow = null;
    v2.rect = null;
    drawField();
  }
});
// Source wells use the same click / Shift-click / window / direct-drag model.
function sourceWellMapping(wells, anchor, destination) {
  const a = wellCoord(anchor),
    b = wellCoord(destination),
    mapping = new Map(
      wells.map((w) => {
        const c = wellCoord(w);
        return [
          w,
          "1" + String.fromCharCode(65 + c.a + b.a - a.a) + (c.n + b.n - a.n),
        ];
      }),
    );
  return mapping;
}
function sourceMoveIssue(mapping) {
  if ([...mapping.values()].some((well) => !wellOnPlate(well)))
    return "Wells must fit the source plate.";
  const used = new Set([...fields[state.field].values()].flatMap(links).map((link) => link.well));
  if ([...mapping.values()].some((well) => used.has(well) && !mapping.has(well)))
    return "A destination well already has assignments.";
  if ([...fields[state.field]].some(([key, spot]) =>
    r3.protected.has(state.field + ":" + key) && links(spot).some((link) => mapping.has(link.well))))
    return "Linked spots are protected.";
  return "";
}
function moveSourceWells(wells, anchor, destination) {
  const mapping = sourceWellMapping(wells, anchor, destination);
  const issue = sourceMoveIssue(mapping);
  if (issue) return toast("Move cancelled: " + issue);
  const previousSelection = { wells: [...r3.wellSelection], active: state.well };
  const history = r3.history.at(-1);
  change("Move selected source wells", () => {
    for (const [key, s] of fields[state.field])
      fields[state.field].set(
        key,
        pack(
          links(s).map((l) =>
            mapping.has(l.well) ? { ...l, well: mapping.get(l.well) } : l,
          ),
        ),
      );
    r3.wellSelection = new Set(mapping.values());
    state.well = mapping.get(anchor);
  });
  const entry = r3.history.at(-1);
  if (entry && entry !== history) {
    entry.beforeWells = previousSelection;
    entry.afterWells = { wells: [...r3.wellSelection], active: state.well };
  }
}
const plateBeforeExactSelection = renderPlate;
renderPlate = () => {
  plateBeforeExactSelection();
  for (const b of document.querySelectorAll("#plate [data-well]")) {
    const w = b.dataset.well;
    b.onpointerenter = null;
    b.onpointerdown = (e) => {
      if (e.button !== 0) return;
      if (r3.wellMove) {
        r3.wellMove = false;
        sourcePaste(w, true);
        return;
      }
      e.preventDefault();
      b.focus();
      const selected = [...r3.wellSelection];
      const add = e.shiftKey || e.ctrlKey || e.metaKey;
      const fromSelection = r3.wellSelection.has(w);
      const occupied = [...fields[state.field].values()].some((spot) => links(spot).some((link) => link.well === w));
      const moving = !add && (fromSelection || occupied);
      const prior = moving && !fromSelection ? [w] : selected;
      selection.wellGesture = { start: w, last: w, moving, prior, add, x: e.clientX, y: e.clientY };
      if (moving && !fromSelection) {
        r3.wellSelection = new Set([w]);
        state.well = w;
        paintWellSelection();
      }
      $("plate").setPointerCapture(e.pointerId);
      if (!moving) {
        r3.wellSelection = new Set(
          selection.wellGesture.add ? [...prior, w] : [w],
        );
        state.well = w;
        setTool("select");
        paintWellSelection();
      }
    };
  }
};
$("plate").onpointermove = (e) => {
  const d = selection.wellGesture;
  if (!d) return;
  const b = document
    .elementFromPoint(e.clientX, e.clientY)
    ?.closest("#plate [data-well]");
  if (d.moving) {
    previewWellDrag(d, e, b?.dataset.well);
    return;
  }
  if (!b) return;
  d.last = b.dataset.well;
  const a = wellCoord(d.start),
    c = wellCoord(d.last),
    keys = [];
  for (let x = Math.min(a.a, c.a); x <= Math.max(a.a, c.a); x++)
    for (let y = Math.min(a.n, c.n); y <= Math.max(a.n, c.n); y++)
      keys.push("1" + String.fromCharCode(65 + x) + y);
  r3.wellSelection = new Set([...(d.add ? d.prior : []), ...keys]);
  paintWellSelection();
};
$("plate").onpointerup = (e) => {
  const d = selection.wellGesture;
  if (!d) return;
  selection.wellGesture = null;
  clearWellDragPreview();
  const w = document
    .elementFromPoint(e.clientX, e.clientY)
    ?.closest("#plate [data-well]")?.dataset.well;
  if (d.moving && w && w !== d.start) moveSourceWells(d.prior, d.start, w);
  else if (d.moving) {
    r3.wellSelection = new Set([d.start]);
    state.well = d.start;
    paintWellSelection();
  }
  drawField();
};
$("plate").onpointercancel = $("plate").onlostpointercapture = () => {
  selection.wellGesture = null;
  clearWellDragPreview();
};
function clearWellDragPreview() {
  $("wellDragGhost")?.remove();
  $("plate").querySelectorAll(".well-drop-target, .well-drop-invalid").forEach((well) =>
    well.classList.remove("well-drop-target", "well-drop-invalid"));
}
function previewWellDrag(gesture, event, destination) {
  if (Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) < 3) return;
  let ghost = $("wellDragGhost");
  if (!ghost) {
    ghost = document.createElement("div");
    ghost.id = "wellDragGhost";
    ghost.setAttribute("aria-hidden", "true");
    for (const well of gesture.prior) {
      const element = $("plate").querySelector(`[data-well="${well}"]`);
      if (!element) continue;
      const rect = element.getBoundingClientRect(), dot = document.createElement("span");
      Object.assign(dot.style, {
        top: rect.top + "px", left: rect.left + "px",
        width: rect.width + "px", height: rect.height + "px", background: color(well),
      });
      ghost.append(dot);
    }
    document.body.append(ghost);
  }
  ghost.style.transform = `translate(${event.clientX - gesture.x}px, ${event.clientY - gesture.y}px)`;
  $("plate").querySelectorAll(".well-drop-target, .well-drop-invalid").forEach((well) =>
    well.classList.remove("well-drop-target", "well-drop-invalid"));
  if (!destination) return;
  const mapping = sourceWellMapping(gesture.prior, gesture.start, destination);
  const className = sourceMoveIssue(mapping) ? "well-drop-invalid" : "well-drop-target";
  for (const well of mapping.values()) {
    if (wellOnPlate(well)) $("plate").querySelector(`[data-well="${well}"]`)?.classList.add(className);
  }
}
const pasteSourceBeforeSelection = sourcePaste;
sourcePaste = (w, move = false) => {
  const p = r3.clipboard,
    dest = [...r3.wellSelection];
  if (move || p?.kind !== "wells" || p.mode !== productionMode || p.wells?.length !== 1 || dest.length < 2)
    return pasteSourceBeforeSelection(w, move);
  const targets = dest.filter((well) => well !== p.wells[0]);
  if (!targets.length)
    return toast("Select destination wells other than the copied source.");
  const additions = p.entries.flatMap((e) =>
    targets.map((well) => ({
      ...e,
      fi: state.field,
      link: { ...e.link, well },
    })),
  );
  if (!additions.length) return toast("The copied well has no dispense links.");
  if (additions.some((e) => !wellOnPlate(e.link.well) || !inGrid(e.key)))
    return toast("Paste blocked: copied spots or wells do not fit the destination.");
  if (additions.some((e) => r3.protected.has(e.fi + ":" + e.key)))
    return toast("Paste blocked: target spots are protected.");
  $("sourcePasteText").textContent =
    `Add ${additions.length} dispense links across ${new Set(additions.map((e) => e.key)).size} target spots from ${p.wells[0]} to ${dest.join(", ")}. Existing dispense links remain.`;
  $("sourceDialog").showModal();
  $("confirmSource").onclick = () => {
    change("Paste source well into " + dest.length + " wells", () =>
      additions.forEach((e) =>
        fields[e.fi].set(
          e.key,
          pack([...links(fields[e.fi].get(e.key)), e.link]),
        ),
      ),
    );
    $("sourceDialog").close();
  };
};
const menuSourceBeforeSelection = sourceMenu;
sourceMenu = (e, w) => {
  menuSourceBeforeSelection(e, w);
  const single = document.createElement("button");
  single.role = "menuitem";
  single.textContent = "Copy this well (" + w + ")";
  single.onclick = () => {
    menu.hidden = true;
    const selected = new Set(r3.wellSelection);
    r3.wellSelection = new Set([w]);
    sourceCopy();
    r3.wellSelection = selected;
    paintWellSelection();
  };
  menu.prepend(single);
  if (
    r3.clipboard?.kind === "wells" &&
    r3.clipboard.wells?.length === 1 &&
    r3.wellSelection.size > 1
  ) {
    const b = document.createElement("button");
    b.role = "menuitem";
    b.textContent =
      "Paste copied well into " + r3.wellSelection.size + " selected wells…";
    b.onclick = () => {
      menu.hidden = true;
      sourcePaste(w);
    };
    menu.append(b);
  }
};
