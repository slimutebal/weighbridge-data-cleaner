import { readWorkbook } from "./excel-reader.js";
import { loadShiftRules, classifyShift } from "./shift-classifier.js";
import { inspectCleaningFile } from "./cleaning-orchestrator.js";

// Shift-bucket validation only needs each row's own timestamp, never
// contractor matching — a no-op stub keeps this check fully independent of
// List DT state/logic (List DT is never loaded or touched from here).
function noopJoinContractor() {
  return { contractor: "Unmatched", normalizedDtId: "" };
}

function shiftEvidence({ ledger, cleanRows }) {
  if (ledger.profile !== "ESG") return cleanRows;
  // Preserve an existing shift decision when new invalid-Net preview rows
  // are present. If none previously qualified, usable timestamps can now
  // establish the bucket so an all-invalid-Net file can still be reviewed.
  const legacyEligible = new Set(ledger.entries
    .filter(({ net }) => net != null && net !== "" && !Number.isNaN(Number(net)))
    .map(({ sourceRowId }) => sourceRowId));
  const preferred = cleanRows.filter((row) => legacyEligible.has(row._sourceRowId));
  return preferred.length ? preferred : cleanRows;
}

// Preflight uses the production cleaner and source ledger but needs no List DT.
export async function detectFileShift(file, uploadId = "preflight") {
  const workbook = await readWorkbook(file);
  const shiftRules = await loadShiftRules();
  const result = inspectCleaningFile(workbook, uploadId, { joinContractor: noopJoinContractor });

  if (!result) {
    return {
      profileDetected: false,
      profileId: null,
      detectedShift: "UNKNOWN",
      dsCount: 0,
      nsCount: 0,
      unknownCount: 0,
    };
  }

  const profileId = result.ledger.profile;
  let dsCount = 0;
  let nsCount = 0;
  shiftEvidence(result).forEach((row) => {
    const shift = classifyShift(row._timestamp, profileId, shiftRules);
    if (shift === "DS") dsCount += 1;
    else if (shift === "NS") nsCount += 1;
  });

  const unknownCount = result.reconciliation.issues.filter(
    ({ code }) => code === "LOST_HAULING_ROW"
  ).length;

  let detectedShift;
  if (dsCount > nsCount) detectedShift = "DS";
  else if (nsCount > dsCount) detectedShift = "NS";
  else detectedShift = "UNKNOWN"; // tie (including 0-0) is ambiguous, not a default

  return { profileDetected: true, profileId, detectedShift, dsCount, nsCount, unknownCount, reconciliation: result.reconciliation };
}

export function evaluateBucketMatch(file, bucketId, detection) {
  const { detectedShift, dsCount, nsCount, unknownCount } = detection;

  if (detectedShift === "UNKNOWN") {
    return {
      accepted: false,
      ambiguous: true,
      fileName: file.name,
      bucket: bucketId,
      dsCount,
      nsCount,
      unknownCount,
      reconciliation: detection.reconciliation,
    };
  }

  if (detectedShift !== bucketId) {
    return {
      accepted: false,
      ambiguous: false,
      fileName: file.name,
      bucket: bucketId,
      detectedShift,
      dsCount,
      nsCount,
      unknownCount,
      reconciliation: detection.reconciliation,
    };
  }

  return { accepted: true };
}
