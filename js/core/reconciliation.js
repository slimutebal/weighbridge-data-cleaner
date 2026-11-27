import { ROW_CATEGORY } from "./source-ledger.js";
import { parseWeight, tonnagePrecision } from "./reconciliation-weight.js";

const STRUCTURAL = [ROW_CATEGORY.HEADER, ROW_CATEGORY.SUBTOTAL, ROW_CATEGORY.METADATA, ROW_CATEGORY.BLANK];
const DISCREPANCIES = new Set([
  "LOST_HAULING_ROW", "DUPLICATE_EMISSION", "UNEXPECTED_EMISSION", "CHANGED_RECORDED_NET",
  "CHANGED_REPORT_DATE",
]);

function isHauling(entry) {
  return entry.category === ROW_CATEGORY.VALID || entry.category === ROW_CATEGORY.INVALID;
}

function identity(uploadId, sourceRowId) {
  return JSON.stringify([uploadId, sourceRowId]);
}

export function reconcileFile(ledger, cleanRows) {
  const candidates = ledger.entries.filter(isHauling);
  const sources = new Map(ledger.entries.map((entry) =>
    [identity(entry.uploadId, entry.sourceRowId), entry]
  ));
  const issues = [...ledger.coverageIssues];
  const emitted = new Set();
  const seen = new Set();
  for (const source of ledger.entries) {
    if (source.category === ROW_CATEGORY.UNKNOWN) {
      issues.push({ code: "UNCLASSIFIED_ROW", source, dateKey: source.dateKey });
    }
    if (isHauling(source) && source.netUnits === null) {
      issues.push({ code: "UNQUANTIFIABLE_SOURCE_NET", source, dateKey: source.dateKey });
    }
  }

  const outputs = cleanRows.map((row, index) => {
    const key = identity(row._sourceUploadId, row._sourceRowId);
    const source = sources.get(key);
    const output = {
      index, fileName: ledger.fileName, uploadId: row._sourceUploadId ?? ledger.uploadId, sourceRowId: row._sourceRowId, dateKey: row.TANGGAL,
      net: row.Net, netUnits: parseWeight(row.Net, tonnagePrecision(ledger.profile)),
    };
    const addIssue = (code, details) => issues.push({
      code, source, output, dateKey: output.dateKey, ...details,
    });
    if (row._sourceRowId && seen.has(key)) addIssue("DUPLICATE_EMISSION");
    seen.add(key);
    if (!source || !isHauling(source)) {
      addIssue("UNEXPECTED_EMISSION");
    } else {
      emitted.add(key);
      if (source.dateKey && source.dateKey !== output.dateKey) {
        addIssue("CHANGED_REPORT_DATE", { dateKey: null });
      }
      if (output.netUnits !== null && source.netUnits !== output.netUnits) {
        const differenceUnits = source.netUnits === null ? undefined : output.netUnits - source.netUnits;
        addIssue("CHANGED_RECORDED_NET", { differenceUnits });
      }
    }
    if (output.netUnits === null) addIssue("UNQUANTIFIABLE_OUTPUT_NET");
    return output;
  });
  for (const source of candidates) {
    if (!emitted.has(identity(source.uploadId, source.sourceRowId))) {
      issues.push({ code: "LOST_HAULING_ROW", source, dateKey: source.dateKey });
    }
  }
  return { candidates, outputs, issues };
}

export function summarizeReconciliation(profile, candidates, outputs, issues, entries = []) {
  const structuralCounts = Object.fromEntries(STRUCTURAL.map((category) => [category, 0]));
  for (const entry of entries) {
    if (Object.hasOwn(structuralCounts, entry.category)) structuralCounts[entry.category] += 1;
  }
  const rawKnownUnits = candidates.reduce((sum, entry) => sum + (entry.netUnits ?? 0n), 0n);
  const cleanKnownUnits = outputs.reduce((sum, entry) => sum + (entry.netUnits ?? 0n), 0n);
  const rawUnits = issues.some(({ code }) =>
    code === "UNQUANTIFIABLE_SOURCE_NET" || code === "UNCLASSIFIED_ROW" || code === "INCOMPLETE_SOURCE_COVERAGE"
  ) ? null : rawKnownUnits;
  const cleanUnits = issues.some(({ code }) => code === "UNQUANTIFIABLE_OUTPUT_NET") ? null : cleanKnownUnits;
  const differenceUnits = rawUnits === null || cleanUnits === null ? null : cleanUnits - rawUnits;
  const status = issues.some(({ code }) => DISCREPANCIES.has(code)) || (differenceUnits !== null && differenceUnits !== 0n)
    ? "DISCREPANCY"
    : issues.length ? "INCOMPLETE"
      : candidates.length ? "RECONCILED" : "NO_HAULING_DATA";
  return {
    profile, precision: tonnagePrecision(profile), status, issues, structuralCounts,
    rawRowCount: candidates.length, cleanRowCount: outputs.length,
    rawKnownUnits, cleanKnownUnits, rawUnits, cleanUnits, differenceUnits,
  };
}

export function summarizeRunTonnage(files, sourceUnavailable = false) {
  let rawKnownUnits = 0n;
  let cleanKnownUnits = 0n;
  for (const { reconciliation: report } of files) {
    const kgPerUnit = report.profile === "ESG" ? 10n : 1n;
    rawKnownUnits += report.rawKnownUnits * kgPerUnit;
    cleanKnownUnits += report.cleanKnownUnits * kgPerUnit;
  }
  const rawUnits = sourceUnavailable || files.some(({ reconciliation }) => reconciliation.rawUnits === null) ? null : rawKnownUnits;
  const cleanUnits = files.some(({ reconciliation }) => reconciliation.cleanUnits === null) ? null : cleanKnownUnits;
  return {
    precision: 3, rawKnownUnits, cleanKnownUnits, rawUnits, cleanUnits,
    differenceUnits: rawUnits === null || cleanUnits === null ? null : cleanUnits - rawUnits,
  };
}
