const nav = document.querySelector(".nav");
const fileBar = document.querySelector(".file-bar");
const navigationRow = document.createElement("div");
navigationRow.className = "editor-navigation";
nav.before(navigationRow);
navigationRow.append(nav, fileBar);
fileBar.insertAdjacentHTML("afterbegin", '<div class="page-history" aria-label="Page history"><button id="pageBack" disabled>‹ Back</button><button id="pageForward" disabled>Forward ›</button></div>');
$("activeFilename").after($("fieldSelect"));
$("fieldSelect").hidden = true;

const differenceLegend = document.createElement("aside");
differenceLegend.id = "differenceLegend";
differenceLegend.className = "floating-legend";
differenceLegend.setAttribute("aria-label", "Position differences");
differenceLegend.hidden = true;
for (const [kind, symbol] of Object.entries(reviewSymbols)) {
  const item = reviewLegendItem(symbol);
  item.dataset.reviewSymbol = kind;
  differenceLegend.append(item);
}
const targetCompareLegend = document.createElement("aside");
targetCompareLegend.id = "targetCompareLegend";
targetCompareLegend.className = "floating-legend";
targetCompareLegend.setAttribute("aria-label", "Target comparison file colors");
targetCompareLegend.hidden = true;
document.body.append(differenceLegend, targetCompareLegend);
const main = document.querySelector("main");
let differenceInspection = null;
function currentDifferenceInspection() {
  return differenceInspection?.layerId === app.activeId &&
    differenceInspection.slot === state.field &&
    differenceInspection.revision === app.experimentRevision &&
    !app.compareIds.size ? differenceInspection : null;
}
function syncDifferenceLegend() {
  if (!$("differenceLegend")) return;
  const inspection = state.tab === "field" ? currentDifferenceInspection() : null;
  const inspecting = !!inspection;
  differenceLegend.hidden = !inspecting && (state.tab !== "review" || $("reviewScope").value !== "experiment");
  differenceLegend.querySelector('[data-review-symbol="blank"]').hidden = inspection
    ? !inspection.map.blank : !experimentResult?.review.steps.some((step) => step.compared && step.role === "cells");
  $("spotSummary").hidden = inspecting || app.compareIds.size > 0;
  targetCompareLegend.hidden = state.tab !== "target" || !app.compareIds.size;
  const height = differenceLegend.offsetHeight + targetCompareLegend.offsetHeight;
  main.style.marginBottom = height ? height + "px" : "";
  main.style.setProperty("--floating-legend-height", height + "px");
}
const legendResize = new ResizeObserver(syncDifferenceLegend);
legendResize.observe(differenceLegend);
legendResize.observe(targetCompareLegend);

const drawFieldWithoutReviewMarks = drawField;
drawField = () => {
  drawFieldWithoutReviewMarks();
  const inspection = currentDifferenceInspection();
  if (inspection && state.tab === "field") {
    const ctx = canvas.getContext("2d"), zoom = Number($("fieldZoom").value);
    ctx.save();
    for (const [kind, keys] of Object.entries(inspection.map)) {
      for (const key of keys) {
        const [row, col] = keyParts(key);
        const x = 40 + (col - .5) * zoom, y = 34 + (row - .5) * zoom;
        ctx.fillStyle = "#f8fbfd";
        ctx.fillRect(x - zoom * .38, y - zoom * .38, zoom * .76, zoom * .76);
        drawReviewMark(ctx, kind, x, y, zoom * .66);
      }
    }
    ctx.restore();
  }
  syncDifferenceLegend();
};
$("fieldZoom").oninput = () => drawField();

const viewSourceTotals = $("wellTotals").closest(".review-panel");
viewSourceTotals.classList.add("source-review-totals");
$("metrics").after(viewSourceTotals);

const backPages = [], forwardPages = [];
function updatePageButtons() {
  $("pageBack").disabled = !backPages.length;
  $("pageForward").disabled = !forwardPages.length;
}
function resetPageHistory() {
  backPages.length = forwardPages.length = 0;
  differenceInspection = null;
  updatePageButtons();
}
function capturePage(focus = null) {
  const review = $("experimentResults");
  return {
    tab: state.tab, layerId: app.activeId, slot: state.field,
    comparison: [...app.compareIds], selected: state.selected, keys: [...selectedKeys()],
    window: state.spotWindow,
    tool: state.tool, difference: currentDifferenceInspection(),
    scope: $("reviewScope").value, reviewField: $("reviewTargetField").value,
    sections: new Set([...review.querySelectorAll("details[open]")].map((detail) => detail.dataset.reviewSection)),
    scroll: [window.scrollX, window.scrollY], grid: [$("gridWrap").scrollLeft, $("gridWrap").scrollTop],
    zoom: $("fieldZoom").value, focus,
  };
}
function rememberPage(focus) {
  if (!app.initializing) {
    backPages.push(capturePage(focus));
    if (backPages.length > 40) backPages.shift();
    forwardPages.length = 0;
    updatePageButtons();
  }
}
const setTabWithoutHistory = setTab;
setTab = (tab, { record = true } = {}) => {
  if (tab !== state.tab) {
    if (record) rememberPage($(state.tab + "Tab"));
    if (tab !== "field") differenceInspection = null;
    closeOpenHelp?.();
    menu.hidden = true;
  }
  setTabWithoutHistory(tab);
  document.body.classList.toggle("view-templates", tab === "templates");
  document.body.classList.toggle("view-review", tab === "review");
  $("fieldSelect").hidden = tab !== "field";
  syncDifferenceLegend();
};
function traversePages(from, to) {
  if (!from.length) return;
  const page = from.pop();
  const focus = document.activeElement?.closest(".main") ? document.activeElement : $(state.tab + "Tab");
  to.push(capturePage(focus));
  if (app.compareIds.size) setComparison();
  if (app.layers.some((layer) => layer.id === page.layerId)) activate(page.layerId);
  if (ids().includes(page.slot)) selectField(page.slot);
  $("reviewScope").value = page.scope;
  setTab(page.tab, { record: false });
  if (page.comparison.length) {
    const compatible = alignedLayers().filter((layer) => page.comparison.includes(layer.id));
    if (compatible.length > 1) setComparison(compatible.map((layer) => layer.id));
  }
  if (page.tab === "review") {
    if (page.scope === "file") {
      $("reviewTargetField").value = page.reviewField;
      renderFieldReview();
    }
    for (const detail of $("experimentResults").querySelectorAll("details[data-review-section]"))
      detail.open = page.sections.has(detail.dataset.reviewSection);
  } else if (page.tab === "field") {
    differenceInspection = page.difference;
    if (!app.compareIds.size) {
      setTool(page.tool);
      state.selected = page.selected;
      setSpotSelection(page.keys, page.window);
    }
  }
  updatePageButtons();
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (state.tab !== page.tab) return;
    if (page.tab === "field") {
      $("fieldZoom").value = page.zoom;
      drawField();
      $("gridWrap").scrollTo(...page.grid);
    }
    window.scrollTo(...page.scroll);
    (page.focus?.isConnected ? page.focus : $(page.tab + "Tab"))?.focus({ preventScroll: true });
  }));
}
$("pageBack").onclick = () => traversePages(backPages, forwardPages);
$("pageForward").onclick = () => traversePages(forwardPages, backPages);
