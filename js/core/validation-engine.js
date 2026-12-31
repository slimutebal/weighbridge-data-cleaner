import { WEIGHT_ISSUE_CODES } from "./weight-integrity.js";
import { classifyWeighingDatetimeRow, DATETIME_PAIR_STATUS } from "./weighing-datetime.js";

export function computeGroupValidation(group) {
  const rows = group.rows;

  const reconciliation = group.reconciliation;

  const notaCounts = new Map();
  rows.forEach((row) => {
    const nota = row["NO.NOTA"];
    notaCounts.set(nota, (notaCounts.get(nota) || 0) + 1);
  });
  const duplicateNotaRows = rows.filter((row) => notaCounts.get(row["NO.NOTA"]) > 1);

  const missingContractorRows = rows.filter((row) => row.Contractor === "Unmatched");
  const missingSourceRows = rows.filter((row) => !row.Source);
  const missingGradeRows = rows.filter((row) => !row.Grade);

  // Row-level detected shift (IV-1) is preserved per row in _detectedShift
  // (clean output Shift is always the declared bucket, v0.2 pilot fix); rows
  // whose detected shift differs from the group's declared bucket are
  // surfaced as a warning here rather than split into a separate copy group
  // (see DECISIONS.md).
  const shiftWarningRows = rows.filter((row) => row._detectedShift !== group.bucket);

  // PILE ID integrity (v0.2.0-prepilot): within one operational group, a
  // single PILE ID must resolve to exactly one Source. A Source mapping to
  // several PILE IDs is normal and not flagged. Blank PILE ID / blank Source
  // rows are excluded here — those are already covered by the missing-field
  // counts above.
  const sourcesByPileId = new Map();
  rows.forEach((row) => {
    const pileId = row["PILE ID"];
    const source = row.Source;
    if (!pileId || !source) return;
    if (!sourcesByPileId.has(pileId)) sourcesByPileId.set(pileId, new Set());
    sourcesByPileId.get(pileId).add(source);
  });
  const conflictingPileIds = Array.from(sourcesByPileId.entries())
    .filter(([, sources]) => sources.size > 1)
    .map(([pileId]) => pileId);
  const conflictingPileIdSet = new Set(conflictingPileIds);
  const pileIdSourceConflictRows = rows.filter((row) =>
    conflictingPileIdSet.has(row["PILE ID"])
  );

  const lostRowDetails = reconciliation?.issues.filter(({ code }) => code === "LOST_HAULING_ROW")
    ?? group.lostRowsDetail ?? [];

  // Row-level weight integrity (v1.1.0, DECISIONS.md D010): each clean row
  // carries a _weightIntegrity result attached by its profile cleaner
  // (js/core/weight-integrity.js) — disabled/valid rows have issueCode ===
  // null and are excluded here. A row only ever carries one, most-specific
  // issue code, so these per-code counts never double-count a row and
  // always sum to weightIntegrityIssueCount.
  const weightIntegrityIssueRows = rows.filter(
    (row) => row._weightIntegrity && row._weightIntegrity.issueCode
  );
  const weightMismatchRows = weightIntegrityIssueRows.filter(
    (row) => row._weightIntegrity.issueCode === WEIGHT_ISSUE_CODES.WEIGHT_CALCULATION_MISMATCH
  );
  const invalidGrossWeightRows = weightIntegrityIssueRows.filter(
    (row) => row._weightIntegrity.issueCode === WEIGHT_ISSUE_CODES.INVALID_GROSS_WEIGHT
  );
  const invalidTareWeightRows = weightIntegrityIssueRows.filter(
    (row) => row._weightIntegrity.issueCode === WEIGHT_ISSUE_CODES.INVALID_TARE_WEIGHT
  );
  const invalidRecordedNetWeightRows = weightIntegrityIssueRows.filter(
    (row) => row._weightIntegrity.issueCode === WEIGHT_ISSUE_CODES.INVALID_RECORDED_NET_WEIGHT
  );
  const negativeWeightValueRows = weightIntegrityIssueRows.filter(
    (row) => row._weightIntegrity.issueCode === WEIGHT_ISSUE_CODES.NEGATIVE_WEIGHT_VALUE
  );
  const grossBelowTareRows = weightIntegrityIssueRows.filter(
    (row) => row._weightIntegrity.issueCode === WEIGHT_ISSUE_CODES.GROSS_BELOW_TARE
  );

  // Low Net Weight Confirmation (v1.3.0): each clean row carries a
  // _lowNetWeight result attached by its profile cleaner
  // (js/core/net-weight-validation.js) — disabled/valid/not-applicable
  // rows have issueCode === null and are excluded here.
  const lowNetWeightRows = rows.filter(
    (row) => row._lowNetWeight && row._lowNetWeight.issueCode
  );

  // Weighing Datetime Conflict (v2.0.0): Loaded Datetime later than Empty
  // Datetime, compared on the existing parsed Date values. Rows with a
  // missing/invalid timestamp are "not verifiable" — counted for information
  // only, never as valid and never blocking.
  const datetimeConflictRows = rows.filter(
    (row) => classifyWeighingDatetimeRow(row) === DATETIME_PAIR_STATUS.CONFLICT
  );
  const datetimeNotVerifiableCount = rows.filter(
    (row) => classifyWeighingDatetimeRow(row) === DATETIME_PAIR_STATUS.NOT_VERIFIABLE
  ).length;

  return {
    reconciliation,
    rawRowCount: reconciliation?.rawRowCount ?? null,
    cleanRowCount: rows.length,
    lostRowCount: lostRowDetails.length,
    lostRowDetails,
    integrityIssueCount: reconciliation?.issues.filter(({ code }) => code !== "LOST_HAULING_ROW").length ?? 0,
    fileIntegrityBlock: Boolean(group.fileIssueIds?.size),
    duplicateNotaCount: duplicateNotaRows.length,
    duplicateNotaRows,
    missingContractorCount: missingContractorRows.length,
    missingContractorRows,
    missingSourceCount: missingSourceRows.length,
    missingSourceRows,
    missingGradeCount: missingGradeRows.length,
    missingGradeRows,
    unmatchedDtCount: missingContractorRows.length,
    unmatchedDtRows: missingContractorRows,
    shiftWarningCount: shiftWarningRows.length,
    shiftWarningRows,
    conflictingPileIds,
    pileIdSourceConflictCount: conflictingPileIds.length,
    pileIdSourceConflictRows,
    weightIntegrityIssueCount: weightIntegrityIssueRows.length,
    weightIntegrityIssueRows,
    weightMismatchCount: weightMismatchRows.length,
    weightMismatchRows,
    invalidGrossWeightCount: invalidGrossWeightRows.length,
    invalidGrossWeightRows,
    invalidTareWeightCount: invalidTareWeightRows.length,
    invalidTareWeightRows,
    invalidRecordedNetWeightCount: invalidRecordedNetWeightRows.length,
    invalidRecordedNetWeightRows,
    negativeWeightValueCount: negativeWeightValueRows.length,
    negativeWeightValueRows,
    grossBelowTareCount: grossBelowTareRows.length,
    grossBelowTareRows,
    lowNetWeightCount: lowNetWeightRows.length,
    lowNetWeightRows,
    datetimeConflictCount: datetimeConflictRows.length,
    datetimeConflictRows,
    datetimeNotVerifiableCount,
  };
}
