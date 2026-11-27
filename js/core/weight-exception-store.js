// Session-scoped approved weight-exception store (v1.2.0). Operator
// declaration only — see DECISIONS.md D011: this never modifies Gross,
// Tare, or Recorded Net, and never deletes the underlying mathematical
// mismatch evidence. It only records that a human confirmed the recorded
// raw Net may continue to be used for a specific source row, and derives
// an operational (not mathematical) resolution state from that record.
//
// State lives at module scope, exactly like js/ui/overview-page.js's
// draftContractorInputs/dtCorrectionStatus pattern — a plain in-memory
// store, reset via an explicit call rather than a framework lifecycle.
// startNewRun() must be called by every path that replaces or clears
// cleaning results (js/ui/result-page.js's reset()/showGroups()) so an
// approval can never survive a Refresh Cleaning, Clear/Reset, or new
// upload's result set (§10 of the phase spec).

let currentRunId = 0;
let approvals = new Map();

export function startNewRun() {
  currentRunId += 1;
  approvals = new Map();
  return currentRunId;
}

export function getRunId() {
  return currentRunId;
}

export function weightExceptionKeyFields(groupId, row) {
  const wi = row._weightIntegrity;
  return {
    groupId,
    sourceUploadId: row._sourceUploadId,
    sourceRowId: wi.sourceRowId,
    grossMinorUnits: wi.grossMinorUnits,
    tareMinorUnits: wi.tareMinorUnits,
    recordedNetMinorUnits: wi.recordedNetMinorUnits,
  };
}

// One upload's physical row is unique within the current run and group.
// Rows without source identity cannot carry approvals.
function buildApprovalKey({
  groupId, sourceUploadId, sourceRowId, grossMinorUnits, tareMinorUnits, recordedNetMinorUnits,
}) {
  if (!sourceUploadId || !sourceRowId) return null;
  return JSON.stringify([currentRunId, groupId, sourceUploadId, sourceRowId, grossMinorUnits, tareMinorUnits, recordedNetMinorUnits]);
}

// Store the complete confirmation and its source evidence in memory.
export function approveException(record) {
  const key = buildApprovalKey(record);
  if (key === null) return null;
  approvals.set(key, {
    ...record,
    runId: currentRunId,
    issueCode: "WEIGHT_CALCULATION_MISMATCH",
    status: "APPROVED_RECORDED_NET",
  });
  return key;
}

export function revokeException(keyFields) {
  approvals.delete(buildApprovalKey(keyFields));
}

export function getApproval(keyFields) {
  return approvals.get(buildApprovalKey(keyFields)) || null;
}

export function getApprovalsForGroup(groupId) {
  return Array.from(approvals.values()).filter((entry) => entry.groupId === groupId);
}

// Derives the three operator-facing counts (§5, §12) from a group's raw
// validation (js/core/validation-engine.js, unchanged) plus this store's
// current approvals — never mutates or recomputes the underlying
// mathematical mismatch data. `weightIntegrityIssueCount` is reduced by
// exactly the approved count, since approvals only ever apply to
// WEIGHT_CALCULATION_MISMATCH rows (validation.weightMismatchRows) — every
// other weight issue type (invalid Gross/Tare/Recorded Net, negative
// weight, Gross below Tare) has no approval workflow and stays fully
// blocking, unaffected by this subtraction.
export function applyApprovalsToValidation(validation, groupId) {
  const mismatchRows = validation.weightMismatchRows || [];
  const approvedCount = mismatchRows.filter((row) =>
    getApproval(weightExceptionKeyFields(groupId, row))
  ).length;

  const totalWeightMismatchCount = validation.weightMismatchCount;
  const unresolvedWeightMismatchCount = totalWeightMismatchCount - approvedCount;

  return {
    ...validation,
    weightIntegrityIssueCount: validation.weightIntegrityIssueCount - approvedCount,
    totalWeightMismatchCount,
    unresolvedWeightMismatchCount,
    approvedWeightExceptionCount: approvedCount,
  };
}
