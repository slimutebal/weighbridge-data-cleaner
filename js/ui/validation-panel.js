import { formatUnits } from "../core/reconciliation-weight.js";
import { READINESS } from "../core/readiness.js";
import { t } from "./i18n.js";

export function renderValidationPlaceholder(container) {
  container.innerHTML = "";

  const placeholder = document.createElement("p");
  placeholder.className = "placeholder-text";
  placeholder.textContent = t("validation.placeholder");

  container.appendChild(placeholder);
}

// Display-only remapping of the core readiness enum (js/core/readiness.js,
// untouched) to the same short-label translation keys already used for the
// group-header chip and profile-tab badge (result-page.js / profile-page.js)
// — one wording per readiness status across the whole app, never a second
// decision.
const READINESS_TILE_KEY = {
  [READINESS.READY]: "readiness.short.ready",
  [READINESS.READY_WITH_INFO]: "readiness.short.readyInfo",
  [READINESS.ACTION_REQUIRED]: "readiness.short.actionRequired",
  [READINESS.FAILED]: "readiness.short.failed",
};

// Same three-color language as .cleaning-status-* / the group-header chip —
// reused, not reinvented, so the tile's accent always agrees with every
// other readiness-driven color in the UI.
const READINESS_TILE_CLASS = {
  [READINESS.READY]: "headline-tile-ready",
  [READINESS.READY_WITH_INFO]: "headline-tile-info",
  [READINESS.ACTION_REQUIRED]: "headline-tile-blocked",
  [READINESS.FAILED]: "headline-tile-blocked",
};

function createHeadlineTile(label, value, extraClass) {
  const tile = document.createElement("div");
  tile.className = extraClass ? `headline-tile ${extraClass}` : "headline-tile";

  const labelEl = document.createElement("div");
  labelEl.className = "headline-tile-label";
  labelEl.textContent = label;

  const valueEl = document.createElement("div");
  valueEl.className = "headline-tile-value";
  valueEl.textContent = value;

  tile.appendChild(labelEl);
  tile.appendChild(valueEl);
  return tile;
}

// Four headline tiles (Rows / Tonnage / Tonnage Difference / Readiness),
// consuming only values already computed elsewhere (validation object from
// validation-engine.js, readiness object from computeGroupReadiness) —
// never a second row-count, tonnage sum, difference, or readiness decision.
// Exported (UI-5B) so profile-page.js can place these tiles in the Summary
// section while the detailed metrics list below lives in Validation &
// Issues — same values either way, never a second computation.
export function renderHeadlineMetrics(container, validation, decimalSeparator, readiness) {
  const report = validation.reconciliation;
  const grid = document.createElement("div");
  grid.className = "headline-metrics";

  grid.appendChild(
    createHeadlineTile(
      t("headline.rows"),
      t("headline.rawCleanValue", { raw: validation.rawRowCount, clean: validation.cleanRowCount })
    )
  );

  grid.appendChild(
    createHeadlineTile(
      t("headline.tonnage"),
      t("headline.rawCleanValue", {
        raw: formatReconciliationTonnage(report, "raw", decimalSeparator),
        clean: formatReconciliationTonnage(report, "clean", decimalSeparator),
      })
    )
  );

  grid.appendChild(
    createHeadlineTile(
      t("headline.tonnageDifference"),
      formatReconciliationTonnage(report, "difference", decimalSeparator),
      report.differenceUnits === 0n ? "headline-tile-diff-zero" : "headline-tile-diff-nonzero"
    )
  );

  grid.appendChild(
    createHeadlineTile(
      t("headline.readiness"),
      t(READINESS_TILE_KEY[readiness.status]),
      READINESS_TILE_CLASS[readiness.status]
    )
  );

  container.appendChild(grid);
}

function createMetricRow(label, value) {
  const row = document.createElement("div");
  row.className = "metric-row";

  const labelEl = document.createElement("span");
  labelEl.className = "metric-label";
  labelEl.textContent = label;

  const valueEl = document.createElement("span");
  valueEl.className = "metric-value";
  valueEl.textContent = value;

  row.appendChild(labelEl);
  row.appendChild(valueEl);
  return row;
}

export function formatReconciliationTonnage(report, side, separator) {
  const units = report[side + "Units"];
  if (units !== null) return formatUnits(units, report.precision, separator, side === "difference");
  const known = report[side + "KnownUnits"];
  return known === undefined ? t("integrity.unavailable") : t("integrity.incompleteTonnage", {
    known: formatUnits(known, report.precision, separator),
  });
}

function appendTonnageMetrics(wrap, report, separator) {
  const metrics = [
    ["validation.rawTonnage", "raw"], ["validation.cleanTonnage", "clean"],
    ["validation.tonnageDifference", "difference"],
  ];
  for (const [label, side] of metrics) {
    wrap.appendChild(createMetricRow(t(label), formatReconciliationTonnage(report, side, separator)));
  }
}

function formatSourceCell(value) {
  if (value == null || value === "") return t("integrity.blank");
  if (value instanceof Date && Number.isFinite(value.getTime())) return value.toLocaleString();
  if (typeof value === "object") return [value.error, value.formula].filter(Boolean).join(" / ");
  return String(value);
}

export function renderReconciliation(container, report, separator, { fileLevel = false, issues = report.issues } = {}) {
  const wrap = document.createElement("div");
  wrap.className = "validation-metrics";
  wrap.appendChild(createMetricRow(t("integrity.status"), t("integrity." + report.status)));
  wrap.appendChild(createMetricRow(t("validation.rawRows"), report.rawRowCount));
  wrap.appendChild(createMetricRow(t("validation.cleanRows"), report.cleanRowCount));
  appendTonnageMetrics(wrap, report, separator);
  if (fileLevel) {
    for (const [category, count] of Object.entries(report.structuralCounts)) {
      wrap.appendChild(createMetricRow(t("integrity." + category), count));
    }
  }

  const counts = new Map();
  for (const { code } of report.issues) counts.set(code, (counts.get(code) ?? 0) + 1);
  for (const [code, count] of counts) {
    wrap.appendChild(createMetricRow(t("integrity." + code), count));
  }
  container.appendChild(wrap);
  if (issues.length) {
    const list = document.createElement("ul");
    list.className = "warning-list";
    for (const { code, source, output, differenceUnits } of issues) {
      const item = document.createElement("li");
      const location = source || output;
      const evidence = [t("integrity." + code)];
      if (location) {
        evidence.unshift(t("integrity.sourceLocation", {
          file: location.fileName,
          row: location.sourceRowId ?? t("integrity.unavailable"),
          id: location.uploadId,
        }));
      }
      if (source && source.reasons) {
        const reasons = source.reasons.map((reason) => t("integrity.reason." + reason)).join(", ");
        evidence.push(reasons);
      }
      if (source && code === "UNCLASSIFIED_ROW") {
        evidence.push(source.cells.filter((value) => value != null && value !== "").map(formatSourceCell).join(" | "));
      } else if (source) {
        evidence.push(t("integrity.sourceEvidence", {
          ticket: formatSourceCell(source.ticket), timestamp: formatSourceCell(source.timestampRaw),
          net: formatSourceCell(source.net),
        }));
      }
      if (output) {
        evidence.push(t("integrity.outputNet", { net: formatSourceCell(output.net) }));
      }
      if (differenceUnits !== undefined) {
        evidence.push(t("integrity.rowDifference", {
          net: formatUnits(differenceUnits, report.precision, separator, true),
        }));
      }
      item.textContent = evidence.filter(Boolean).join(" · ");
      list.appendChild(item);
    }
    container.appendChild(list);
  }
}

export function renderRunTonnage(container, report, separator) {
  const wrap = document.createElement("div");
  wrap.className = "validation-metrics";
  appendTonnageMetrics(wrap, report, separator);
  container.appendChild(wrap);
}

export function renderDetailedMetrics(container, validation, decimalSeparator = ".") {
  renderReconciliation(container, validation.reconciliation, decimalSeparator);
  if (validation.fileIntegrityBlock) {
    const note = document.createElement("p");
    note.textContent = t("integrity.seeFileIssues");
    container.appendChild(note);
  }
  const wrap = document.createElement("div");
  wrap.className = "validation-metrics";

  wrap.appendChild(createMetricRow(t("validation.duplicateNota"), validation.duplicateNotaCount));
  wrap.appendChild(createMetricRow(t("validation.missingContractor"), validation.missingContractorCount));
  wrap.appendChild(createMetricRow(t("validation.missingSource"), validation.missingSourceCount));
  wrap.appendChild(createMetricRow(t("validation.missingGrade"), validation.missingGradeCount));
  wrap.appendChild(createMetricRow(t("validation.unmatchedDtRows"), validation.unmatchedDtCount));
  wrap.appendChild(
    createMetricRow(t("validation.timestampWindowInfoRows"), validation.shiftWarningCount)
  );
  wrap.appendChild(
    createMetricRow(t("validation.pileIdSourceConflicts"), validation.pileIdSourceConflictCount)
  );

  // Weight Integrity metrics (v1.1.0 D010, resolution workflow v1.2.0
  // D011) — compact per-category counts; full row-level detail lives in
  // the dedicated Weight Integrity Issues section (js/ui/profile-page.js),
  // never duplicated here. Total/Unresolved/Approved must stay visibly
  // distinct (§14 of the v1.2.0 spec): an approved exception is never
  // folded back into "0 mismatches" — the mathematical total always
  // remains visible even once every mismatch has been approved.
  wrap.appendChild(
    createMetricRow(
      t("validation.totalWeightMismatches"),
      validation.totalWeightMismatchCount ?? validation.weightMismatchCount
    )
  );
  wrap.appendChild(
    createMetricRow(
      t("validation.unresolvedWeightMismatches"),
      validation.unresolvedWeightMismatchCount ?? validation.weightMismatchCount
    )
  );
  wrap.appendChild(
    createMetricRow(t("validation.approvedWeightExceptions"), validation.approvedWeightExceptionCount || 0)
  );
  wrap.appendChild(
    createMetricRow(t("validation.invalidGrossWeight"), validation.invalidGrossWeightCount)
  );
  wrap.appendChild(
    createMetricRow(t("validation.invalidTareWeight"), validation.invalidTareWeightCount)
  );
  wrap.appendChild(
    createMetricRow(t("validation.invalidRecordedNetWeight"), validation.invalidRecordedNetWeightCount)
  );
  wrap.appendChild(createMetricRow(t("validation.grossBelowTare"), validation.grossBelowTareCount));
  wrap.appendChild(
    createMetricRow(t("validation.negativeWeightValue"), validation.negativeWeightValueCount)
  );

  // Low Net Weight Confirmation metrics (v1.3.0) — same Total/Unresolved/
  // Approved distinction as the weight-mismatch metrics above, never
  // folded into "0" once every low-Net row has been approved (phase spec
  // §18).
  wrap.appendChild(
    createMetricRow(
      t("validation.lowNetWeightTotal"),
      validation.totalLowNetCount ?? validation.lowNetWeightCount ?? 0
    )
  );
  wrap.appendChild(
    createMetricRow(
      t("validation.lowNetWeightUnresolved"),
      validation.unresolvedLowNetCount ?? validation.lowNetWeightCount ?? 0
    )
  );
  wrap.appendChild(
    createMetricRow(t("validation.lowNetWeightApproved"), validation.approvedLowNetExceptionCount || 0)
  );

  // Weighing Datetime Conflict (v2.0.0) — Total / Unresolved / Confirmed,
  // plus an informational not-verifiable count (never blocking).
  wrap.appendChild(
    createMetricRow(
      t("validation.datetimeConflictTotal"),
      validation.totalDatetimeConflictCount ?? validation.datetimeConflictCount ?? 0
    )
  );
  wrap.appendChild(
    createMetricRow(
      t("validation.datetimeConflictUnresolved"),
      validation.unresolvedDatetimeConflictCount ?? validation.datetimeConflictCount ?? 0
    )
  );
  wrap.appendChild(
    createMetricRow(
      t("validation.datetimeConflictConfirmed"),
      validation.confirmedDatetimeConflictCount || 0
    )
  );
  wrap.appendChild(
    createMetricRow(t("validation.datetimeNotVerifiable"), validation.datetimeNotVerifiableCount || 0)
  );

  container.appendChild(wrap);
}
