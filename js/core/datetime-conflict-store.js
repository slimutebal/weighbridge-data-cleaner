// Session-scoped confirmed Weighing Datetime Conflict store (v2.0.0),
// following the model of js/core/low-net-weight-store.js and
// js/core/weight-exception-store.js, but kept fully separate from both:
// a datetime confirmation never resolves a weight exception and vice versa.
//
// Operator declaration only: confirming acknowledges an exception for one
// specific source row. It never edits, swaps, or hides either timestamp,
// never changes a clean row or the TSV output, and the chronological
// conflict itself stays visible and countable.
//
// State is in-memory at module scope (never persisted to localStorage or
// any database). startNewRun() must be called by every path that replaces
// or clears cleaning results (js/ui/result-page.js reset()/showGroups()) so
// a confirmation can never survive Refresh Cleaning, Clear/Reset, or a new
// cleaning run. Own run counter, independent of the other stores.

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

function timeOf(value) {
  return value instanceof Date ? value.getTime() : null;
}

// Identity = run + cleaning group + upload + physical source row + the exact
// conflicting timestamp pair. NO.NOTA / NO. DT are deliberately not part of
// it (duplicates must never share a confirmation).
export function datetimeConflictKeyFields(groupId, row) {
  return {
    groupId,
    sourceUploadId: row._sourceUploadId,
    sourceRowId: row._sourceRowId,
    loadedTime: timeOf(row["Loaded Datetime"]),
    emptyTime: timeOf(row["Empty Datetime"]),
  };
}

function buildApprovalKey({ groupId, sourceUploadId, sourceRowId, loadedTime, emptyTime }) {
  if (!sourceUploadId || !sourceRowId) return null;
  if (loadedTime === null || emptyTime === null) return null;
  return JSON.stringify([currentRunId, groupId, sourceUploadId, sourceRowId, loadedTime, emptyTime]);
}

// Stores the confirmation and returns its key. Returns null — and stores
// nothing — when the clarification reason/reference is empty ("confirmed by"
// is optional) or the row has no source identity (such a row cannot carry a confirmation).
export function approveDatetimeConflict(record) {
  const reason = String(record.confirmationReference ?? "").trim();
  const confirmedBy = String(record.confirmedBy ?? "").trim();
  if (!reason) return null;
  const key = buildApprovalKey(record);
  if (key === null) return null;
  approvals.set(key, {
    ...record,
    confirmedBy,
    confirmationReference: reason,
    runId: currentRunId,
    issueCode: "WEIGHING_DATETIME_CONFLICT",
    status: "CONFIRMED_ORIGINAL_DATA",
  });
  return key;
}

export function revokeDatetimeConflict(keyFields) {
  const key = buildApprovalKey(keyFields);
  if (key !== null) approvals.delete(key);
}

export function getDatetimeConflictApproval(keyFields) {
  const key = buildApprovalKey(keyFields);
  return key === null ? null : approvals.get(key) || null;
}

// Total / Unresolved / Confirmed split derived from a group's raw validation
// (js/core/validation-engine.js, unchanged by approvals). The raw
// datetimeConflictCount is never reduced.
export function applyDatetimeApprovalsToValidation(validation, groupId) {
  const conflictRows = validation.datetimeConflictRows || [];
  const confirmedCount = conflictRows.filter((row) =>
    getDatetimeConflictApproval(datetimeConflictKeyFields(groupId, row))
  ).length;

  const totalDatetimeConflictCount = validation.datetimeConflictCount || 0;

  return {
    ...validation,
    totalDatetimeConflictCount,
    unresolvedDatetimeConflictCount: totalDatetimeConflictCount - confirmedCount,
    confirmedDatetimeConflictCount: confirmedCount,
  };
}
