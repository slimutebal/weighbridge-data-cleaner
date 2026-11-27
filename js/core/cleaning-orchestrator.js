import { readWorkbook } from "./excel-reader.js";
import { loadShiftRules, classifyShift } from "./shift-classifier.js";
import { loadListDt, joinContractor } from "./list-dt-manager.js";
import { loadAppConfig } from "./app-settings.js";
import { computeGroupValidation } from "./validation-engine.js";
import { buildGroupSummary } from "./report-builder.js";
import { clean as cleanHync } from "../profiles/hync/cleaner.js";
import { clean as cleanSlnc } from "../profiles/slnc/cleaner.js";
import { clean as cleanEsg } from "../profiles/esg/cleaner.js";
import { trackOperation, OPERATION } from "./operation-activity.js";
import { buildSourceLedger, detectLedgerProfile } from "./source-ledger.js";
import { reconcileFile, summarizeReconciliation, summarizeRunTonnage } from "./reconciliation.js";
import { getGroupKey } from "./group-key.js";

const PROFILE_CLEANERS = [
  { id: "HYNC", clean: cleanHync },
  { id: "SLNC", clean: cleanSlnc },
  { id: "ESG", clean: cleanEsg },
];

// Preflight and cleaning independently inspect the same first-sheet scope.
export function inspectCleaningFile(workbook, uploadId, cleanerOptions) {
  const sheet = workbook.sheets[0];
  const profile = detectLedgerProfile(sheet);
  if (!profile) return null;
  const ledger = buildSourceLedger(sheet, profile, uploadId, workbook.fileName);
  const cleaner = PROFILE_CLEANERS.find(({ id }) => id === profile);
  let result;
  let cleaningError;
  try {
    result = cleaner.clean(workbook, { ...cleanerOptions, uploadId });
  } catch (error) {
    cleaningError = error.message;
  }
  if (cleaningError || (!result && !ledger.coverageIssues.length)) {
    ledger.coverageIssues.push({ code: "INCOMPLETE_SOURCE_COVERAGE", dateKey: null });
  }
  const cleanRows = result?.cleanRows ?? [];
  const facts = reconcileFile(ledger, cleanRows);
  const reconciliation = summarizeReconciliation(
    profile, facts.candidates, facts.outputs, facts.issues, ledger.entries
  );
  return { ledger, cleanRows, facts, reconciliation, cleaningError };
}

export function runCleaning(bucketedFiles) {
  return trackOperation(OPERATION.CLEANING, () => runCleaningUntracked(bucketedFiles));
}

async function runCleaningUntracked(bucketedFiles) {
  const [shiftRules, listDt, appConfig] = await Promise.all([
    loadShiftRules(), loadListDt(), loadAppConfig(),
  ]);
  const cleanerOptions = {
    joinContractor, listDt,
    weightIntegrityConfig: appConfig.weightIntegrity || {},
    minimumNetWeightConfig: appConfig.minimumNetWeight || {},
  };

  const fileErrors = [];
  const files = [];
  const groupMap = new Map();

  for (const [index, { file, bucket, uploadId = `run-file-${index + 1}` }] of bucketedFiles.entries()) {
    try {
      const workbook = await readWorkbook(file);
      const inspected = inspectCleaningFile(workbook, uploadId, cleanerOptions);
      if (!inspected) throw new Error("Could not detect profile (not HYNC, SLNC, or ESG).");
      const { ledger, cleanRows, facts, reconciliation, cleaningError } = inspected;
      const profile = ledger.profile;
      const fileResult = {
        uploadId, fileName: file.name, profile, bucket, ledger, reconciliation,
        unresolvedIssues: [],
      };
      files.push(fileResult);
      if (cleaningError) fileErrors.push({ uploadId, fileName: file.name, profile, message: cleaningError });

      for (const row of cleanRows) {
        // Shift is the declared bucket. Detected shift remains a row-level note.
        row._detectedShift = classifyShift(row._timestamp, profile, shiftRules);
        row.Shift = bucket;
        row._sourceFilename = file.name;
        const key = getGroupKey({ profile, date: row.TANGGAL, bucket });
        if (!groupMap.has(key)) {
          groupMap.set(key, {
            profile, date: row.TANGGAL, bucket,
            rows: [], sourceFiles: new Set(), candidates: [], outputs: [], issues: [],
            fileIssueIds: new Set(),
          });
        }
        const group = groupMap.get(key);
        group.rows.push(row);
        group.sourceFiles.add(file.name);
      }
      fileResult.facts = facts;
    } catch (error) {
      fileErrors.push({ uploadId, fileName: file.name, message: error.message });
    }
  }

  // Reconcile each file first, then attribute date-owned facts to real groups.
  // The file report owns sheet-wide structural counts and unresolved issues.
  for (const file of files) {
    const { candidates, outputs, issues } = file.facts;
    const { profile, bucket } = file;
    const groupForDate = (date) => date ? groupMap.get(getGroupKey({ profile, bucket, date })) : undefined;
    for (const row of candidates) groupForDate(row.dateKey)?.candidates.push(row);
    for (const output of outputs) groupForDate(output.dateKey)?.outputs.push(output);
    for (const issue of issues) {
      const group = groupForDate(issue.dateKey);
      if (group) {
        group.issues.push(issue);
      } else {
        file.unresolvedIssues.push(issue);
        // A date conflict has known affected groups but only one issue owner.
        for (const date of [issue.source?.dateKey, issue.output?.dateKey]) {
          groupForDate(date)?.fileIssueIds.add(file.uploadId);
        }
      }
    }
    delete file.facts;
  }

  const groups = Array.from(groupMap.values()).map((group) => {
    const { profile, date, bucket, rows, sourceFiles } = group;
    const reconciliation = summarizeReconciliation(
      profile, group.candidates, group.outputs, group.issues
    );
    const validation = computeGroupValidation({ ...group, reconciliation });
    return {
      profile, date, bucket, rows, sourceFiles: Array.from(sourceFiles),
      reconciliation, validation, summary: buildGroupSummary(group, validation),
    };
  }).sort((a, b) => getGroupKey(a).localeCompare(getGroupKey(b)));

  return {
    groups,
    files,
    reconciliationTotals: summarizeRunTonnage(files, fileErrors.length > 0),
    warnings: [],
    fileErrors,
    listDtInfo: {
      source: listDt.source,
      recordCount: listDt.recordCount,
      duplicates: listDt.duplicates,
      updatedAt: listDt.updatedAt,
    },
  };
}
