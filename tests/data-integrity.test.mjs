import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { installPipelineEnvironment, repoRoot } from "./helpers/pipeline-harness.mjs";
import { inspectCleaningFile, runCleaning } from "../js/core/cleaning-orchestrator.js";
import { readWorkbook } from "../js/core/excel-reader.js";
import { reconcileFile, summarizeReconciliation } from "../js/core/reconciliation.js";
import { parseWeight, formatUnits } from "../js/core/reconciliation-weight.js";
import { parseToMinorUnits, WEIGHT_ISSUE_CODES } from "../js/core/weight-integrity.js";
import { detectFileShift, evaluateBucketMatch } from "../js/core/shift-bucket-validator.js";
import { computeGroupReadiness, isCopyScopeBlocked } from "../js/core/readiness.js";
import { getGroupKey } from "../js/core/group-key.js";
import { approveException, weightExceptionKeyFields } from "../js/core/weight-exception-store.js";
import { approveLowNetException, lowNetExceptionKeyFields } from "../js/core/low-net-weight-store.js";
import { getEffectiveValidation } from "../js/ui/group-readiness.js";

installPipelineEnvironment();

const chinese = ["流水号", "车号", "毛重", "皮重", "净重", "毛重时间", "日期", "备注", "规格"];
const esg = ["NO", "NO.NOTA", "NO. DT", "TIMBANGAN ISI", "TIMBANGAN KOSONG",
  "TIMBANGAN BERSIH", "JAM TIMBANG ISI", "TANGGAL", "PILE ID", "KODE ORE"];
const day = "2026-05-16";
const nextDay = "2026-05-17";

function hauling(profile, ticket, { date = day, time = "09:00:00", net, reportDate = date } = {}) {
  const clock = time === "09:00:00" ? date + " " + time : time;
  if (profile === "ESG") {
    return [1, ticket, "SCM-LIM 355 DT", 73.26, 24.50, net ?? 48.76, clock, reportDate,
      "SCESG-EX-000119", "L31-07 (NI:1.20)"];
  }
  const marker = profile === "HYNC" ? "SCHY02814" : "SCSL-0000031";
  return [ticket, "SCM-LIM 355 DT", 70000, profile === "HYNC" ? 27430 : 24270,
    net ?? (profile === "HYNC" ? 42570 : 45730), clock, reportDate, marker, "L31_07 (NI:1.20)"];
}

function workbook(rows, { name = "fixture.xlsx", origin = "A1", editSheet } = {}) {
  const book = XLSX.utils.book_new();
  const detail = XLSX.utils.sheet_add_aoa({}, rows, { origin });
  const range = XLSX.utils.decode_range(detail["!ref"]);
  range.s = XLSX.utils.decode_cell(origin);
  detail["!ref"] = XLSX.utils.encode_range(range);
  editSheet?.(detail);
  XLSX.utils.book_append_sheet(book, detail, "Detail");
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([esg, hauling("ESG", "summary")]), "Summary");
  return new File([XLSX.write(book, { type: "buffer", bookType: "xlsx" })], name);
}

function inspect(book) {
  return readWorkbook(book).then((source) => inspectCleaningFile(source, "fixture-id", {
    joinContractor: () => ({ contractor: "SCM", normalizedDtId: "SCM-LIM 355 DT" }),
    weightIntegrityConfig: { enabled: true, profiles: { ESG: { decimalPlaces: 2 } } },
  }));
}

function issueCodes(report) {
  return report.issues.map(({ code }) => code).sort();
}

for (const [profile, headers, raw, clean, difference] of [
  ["HYNC", chinese, 85140n, 42570n, -42570n],
  ["SLNC", chinese, 91460n, 45730n, -45730n],
  ["ESG", esg, 9752n, 4876n, -4876n],
]) {
  test(`${profile} retains independent source evidence at the audit values`, async () => {
    const file = workbook([headers, hauling(profile, "one"), hauling(profile, "two", { time: "invalid" })],
      { origin: "B4" });
    const result = await runCleaning([{ file, bucket: "DS" }]);
    const report = result.files[0].reconciliation;
    assert.deepEqual([report.rawUnits, report.cleanUnits, report.differenceUnits], [raw, clean, difference]);
    assert.deepEqual([report.rawRowCount, report.cleanRowCount, report.status], [2, 1, "DISCREPANCY"]);
    assert.deepEqual(issueCodes(report), ["LOST_HAULING_ROW"]);
    assert.equal(report.issues[0].source.excelRow, 6);
    assert.equal(result.groups[0].rows[0]._sourceRowId, "Detail#R5");
    assert.equal(result.groups[0].reconciliation.differenceUnits, difference);
    assert.equal(computeGroupReadiness(result.groups[0].validation).status, "ACTION_REQUIRED");
    assert.equal(result.files[0].ledger.entries.length, 3);
  });
}

test("equal totals retain offsets, duplicate source-row output and unexpected output", async () => {
  for (const [profile, headers, delta] of [["HYNC", chinese, 0.001], ["ESG", esg, 0.01]]) {
    const { ledger, cleanRows: [first, second] } = await inspect(
      workbook([headers, hauling(profile, "one"), hauling(profile, "two")])
    );
    const altered = [
      { ...first, Net: Number((first.Net + delta).toFixed(3)) },
      { ...second, Net: Number((second.Net - delta).toFixed(3)) },
    ];
    const offsets = reconcileFile(ledger, altered);
    const report = summarizeReconciliation(profile, offsets.candidates, offsets.outputs, offsets.issues);
    assert.equal(report.status, "DISCREPANCY");
    assert.equal(report.differenceUnits, 0n);
    assert.deepEqual(report.issues.map(({ differenceUnits }) => differenceUnits), [1n, -1n]);
    assert.equal(formatUnits(1n, report.precision, ".", true), profile === "ESG" ? "+0.01" : "+0.001");

    const duplicate = reconcileFile(ledger, [first, first]);
    assert.deepEqual(issueCodes(duplicate), ["DUPLICATE_EMISSION", "LOST_HAULING_ROW"]);
    const unexpected = reconcileFile(ledger, [first, { ...second, _sourceUploadId: "another-upload" }]);
    assert.deepEqual(issueCodes(unexpected), ["LOST_HAULING_ROW", "UNEXPECTED_EMISSION"]);
    const missingIdentity = reconcileFile(ledger, [first, { ...second, _sourceRowId: undefined }]);
    assert.deepEqual(issueCodes(missingIdentity), ["LOST_HAULING_ROW", "UNEXPECTED_EMISSION"]);
    const invalidOutput = reconcileFile(ledger, [first, { ...second, Net: false }]);
    assert.deepEqual(issueCodes(invalidOutput), ["UNQUANTIFIABLE_OUTPUT_NET"]);
  }
});

test("ESG preserves invalid Net previews and records lost and unclassified physical rows", async () => {
  const file = workbook([
    esg,
    hauling("ESG", "valid"),
    hauling("ESG", ""),
    hauling("ESG", "bad-time", { time: "2026-02-30 08:00:00" }),
    hauling("ESG", "blank-net", { net: "" }),
    hauling("ESG", "invalid-net", { net: "0x30" }),
    [2, "TOTAL", "", 73.26, 24.50, 48.76],
    ["", "NAMA MATERIAL：LIMONITE ORE"],
    esg,
    hauling("ESG", "other-valid"),
    hauling("ESG", "TOTAL"),
    [...Array(esg.length).fill(""), "unmapped evidence"],
    [""],
  ], { origin: "B4" });
  const { ledger, reconciliation: report, cleanRows } = await inspect(file);
  assert.equal(report.status, "DISCREPANCY");
  assert.equal(report.rawUnits, null);
  assert.equal(report.cleanUnits, null);
  assert.equal(report.differenceUnits, null);
  assert.equal(report.rawKnownUnits, 19504n);
  assert.equal(report.cleanKnownUnits, 14628n);
  assert.deepEqual(cleanRows.slice(1, 3).map(({ Net }) => Net), [null, null]);
  assert.deepEqual(report.issues.filter(({ code }) => code === "LOST_HAULING_ROW")
    .map(({ source }) => source.excelRow), [6, 7]);
  assert.deepEqual(report.issues.filter(({ code }) => code === "UNCLASSIFIED_ROW")
    .map(({ source }) => source.excelRow), [14, 15]);
  assert.deepEqual(report.structuralCounts, {
    REPORT_HEADER: 2, REPORT_SUBTOTAL: 1, METADATA_ROW: 1, BLANK_ROW: 1,
  });
  assert.equal(new Set(ledger.entries.map(({ sourceRowId }) => sourceRowId)).size, 13);
  assert.equal(ledger.entries[11].cells[esg.length], "unmapped evidence");
});

test("a partial ESG block and a conflicting header make source coverage incomplete", async () => {
  const partial = esg.map((label) => ["TIMBANGAN BERSIH", "JAM TIMBANG ISI"].includes(label) ? "" : label);
  const { reconciliation, ledger } = await inspect(workbook([
    esg,
    hauling("ESG", "one"),
    partial,
    hauling("ESG", "two"),
    [...esg, 300],
  ]));
  assert.equal(reconciliation.rawUnits, null);
  assert.equal(reconciliation.rawRowCount, 2);
  assert.equal(reconciliation.issues.filter(({ code }) => code === "INCOMPLETE_SOURCE_COVERAGE").length, 2);
  assert.equal(ledger.entries[2].category, "UNCLASSIFIED_ROW");
  assert.equal(ledger.entries[3].category, "INVALID_HAULING_ROW");
  assert.equal(ledger.entries[4].category, "UNCLASSIFIED_ROW");
});

test("invalid precision and formats stay unavailable while zero and negative Net retain their values", async () => {
  for (const invalid of ["", true, "0x30", "4,500", "1e2", "1_000", Infinity, "-1.234", "12.001"]) {
    assert.equal(parseWeight(invalid, 2), null, String(invalid));
  }
  assert.equal(parseWeight(" -1.23 ", 2), -123n);
  assert.equal(parseWeight("-42", 0), -42n);
  assert.equal(parseWeight(0, 0), 0n);
  assert.equal(parseWeight("-42.5", 0), null);
  assert.deepEqual(parseToMinorUnits(-1.234, 2), { ok: true, minorUnits: 123 },
    "D010 retains its historical parser behavior; reconciliation is independent");
  const file = workbook([
    esg, hauling("ESG", "zero", { net: 0 }),
    hauling("ESG", "negative", { net: -1.23 }),
    hauling("ESG", "excess", { net: -1.234 }),
    hauling("ESG", "boolean", { net: true }),
    hauling("ESG", "error-cell", { net: "" }),
  ], { editSheet: (sheet) => { sheet.F6 = { t: "e", v: 15 }; } });
  const result = await runCleaning([{ file, bucket: "DS" }]);
  const report = result.files[0].reconciliation;
  const rows = result.groups[0].rows;
  assert.deepEqual(rows.map(({ Net }) => Net), [0, -1.23, null, null, null]);
  assert.equal(rows[1]._weightIntegrity.issueCode, WEIGHT_ISSUE_CODES.NEGATIVE_WEIGHT_VALUE);
  assert.equal(report.rawKnownUnits, -123n);
  assert.equal(report.cleanKnownUnits, -123n);
  assert.equal(report.status, "INCOMPLETE");
  assert.equal(result.groups[0].summary.operational[0].netTotal, null);
  assert.equal(result.files[0].ledger.entries[5].net.error, "#VALUE!");
});

test("multi-date same-named uploads aggregate dated issues once and keep uncertain rows at file level", async () => {
  const first = workbook([
    esg, hauling("ESG", "a"),
    hauling("ESG", "b", { date: nextDay }),
    hauling("ESG", "dated-loss", { time: "bad" }),
    hauling("ESG", "undated-loss", { reportDate: "12:00", time: "bad" }),
  ]);
  const second = workbook([esg, hauling("ESG", "c", { date: nextDay })]);
  const other = workbook([chinese, hauling("SLNC", "one")], { name: "unaffected.xlsx" });
  const result = await runCleaning([first, second, other].map((file) => ({ file, bucket: "DS" })));
  const [earlier, later, unaffected] = result.groups;
  assert.deepEqual(result.files.map(({ uploadId }) => uploadId), ["run-file-1", "run-file-2", "run-file-3"]);
  assert.equal(result.files[0].fileName, result.files[1].fileName);
  assert.equal(earlier.reconciliation.issues.length, 1);
  assert.equal(later.reconciliation.issues.length, 0);
  assert.deepEqual(later.rows.map(({ _sourceUploadId }) => _sourceUploadId), ["run-file-1", "run-file-2"]);
  assert.equal(result.files[0].unresolvedIssues.length, 1);
  assert.equal(result.files[0].unresolvedIssues[0].source.ticket, "undated-loss");
  assert.equal(result.files[0].unresolvedIssues[0].dateKey, null);
  assert.equal(result.reconciliationTotals.rawUnits, 289530n);
  assert.equal(result.reconciliationTotals.cleanUnits, 192010n);
  assert.equal(result.reconciliationTotals.differenceUnits, -97520n);
  const blocked = (group) => computeGroupReadiness(group.validation).blocking;
  assert.equal(isCopyScopeBlocked(result, null, blocked), true);
  assert.equal(isCopyScopeBlocked(result, "ESG", blocked), true);
  assert.equal(isCopyScopeBlocked(result, "SLNC", blocked), false);
  assert.equal(blocked(unaffected), false);
});

test("zero-emission files keep their evidence and wrong-bucket preflight remains authoritative", async () => {
  const lostFile = workbook([esg, hauling("ESG", "", { time: "bad", reportDate: "" })]);
  const emptyFile = workbook([esg, [""]]);
  const result = await runCleaning([lostFile, emptyFile].map((file) => ({ file, bucket: "DS" })));
  assert.equal(result.groups.length, 0);
  assert.deepEqual(result.files.map(({ reconciliation }) => reconciliation.status), ["DISCREPANCY", "NO_HAULING_DATA"]);
  assert.deepEqual(result.files.map(({ unresolvedIssues }) => unresolvedIssues.length), [1, 0]);
  const rejected = evaluateBucketMatch(lostFile, "DS", await detectFileShift(lostFile, "upload-1"));
  assert.equal(rejected.accepted, false);
  assert.equal(rejected.ambiguous, true);
  assert.equal(rejected.reconciliation.rawUnits, 4876n);
  assert.equal(rejected.reconciliation.issues[0].source.uploadId, "upload-1");
  const valid = workbook([esg, hauling("ESG", "day")]);
  const wrong = evaluateBucketMatch(valid, "NS", await detectFileShift(valid, "upload-2"));
  assert.equal(wrong.accepted, false);
  assert.equal(wrong.detectedShift, "DS");
  assert.equal(wrong.reconciliation.status, "RECONCILED");

  const combination = await runCleaning([valid, lostFile].map((file) => ({ file, bucket: "DS" })));
  const blocked = (group) => computeGroupReadiness(group.validation).blocking;
  assert.equal(blocked(combination.groups[0]), false);
  assert.equal(isCopyScopeBlocked(combination, "ESG", blocked), true);
});

test("real weight and low-Net approvals cannot clear a reconciliation blocker", async () => {
  const file = workbook([esg, hauling("ESG", "valid", { net: 12.34 }), hauling("ESG", "lost", { time: "bad" })]);
  const result = await runCleaning([{ file, bucket: "DS" }]);
  const group = result.groups[0];
  const groupId = getGroupKey(group);
  const [row] = group.rows;
  approveException(weightExceptionKeyFields(groupId, row));
  approveLowNetException(lowNetExceptionKeyFields(groupId, row));
  const effective = getEffectiveValidation(group);
  assert.equal(effective.approvedWeightExceptionCount, 1);
  assert.equal(effective.approvedLowNetExceptionCount, 1);
  assert.equal(effective.weightIntegrityIssueCount, 0);
  assert.equal(effective.unresolvedLowNetCount, 0);
  assert.equal(computeGroupReadiness(effective).status, "ACTION_REQUIRED");
  assert.equal(isCopyScopeBlocked(result, "ESG", () => computeGroupReadiness(effective).blocking), true);
});

test("ESG invalid-Net previews preserve established wrong-bucket decisions", async () => {
  const validDay = hauling("ESG", "day");
  const unavailableNight = hauling("ESG", "night", { time: day + " 22:00:00", net: "" });
  const mixed = workbook([esg, validDay, unavailableNight,
    hauling("ESG", "night-two", { time: day + " 23:00:00", net: "bad" })]);
  const detection = await detectFileShift(mixed);
  assert.equal(detection.detectedShift, "DS");
  assert.equal(detection.reconciliation.cleanRowCount, 3);
  assert.equal(evaluateBucketMatch(mixed, "NS", detection).accepted, false);

  const invalidOnly = workbook([esg, unavailableNight]);
  const invalidDetection = await detectFileShift(invalidOnly);
  assert.equal(invalidDetection.detectedShift, "NS");
  assert.equal(invalidDetection.reconciliation.status, "INCOMPLETE");
  assert.equal(evaluateBucketMatch(invalidOnly, "NS", invalidDetection).accepted, true);
});

test("D009 report date and declared bucket survive a timestamp crossing midnight", async () => {
  const file = workbook([esg, hauling("ESG", "night", { time: nextDay + " 00:45:00" })]);
  const { groups, files } = await runCleaning([{ file, bucket: "NS" }]);
  assert.equal(groups[0].date, day);
  assert.equal(groups[0].rows[0].Shift, "NS");
  assert.equal(files[0].ledger.entries[1].dateKey, day);
  assert.equal(groups[0].reconciliation.status, "RECONCILED");
});

test("approved ESG first-sheet categories and first physical hauling row match the workbook", async () => {
  const directory = repoRoot + "/samples/esg/";
  const [name] = await readdir(directory);
  const file = new File([await readFile(directory + name)], name);
  const { ledger, reconciliation } = await inspect(file);
  assert.equal(ledger.entries.length, 306);
  assert.equal(ledger.entries.find(({ category }) => category === "VALID_HAULING_ROW").excelRow, 5);
  assert.equal(Object.values(reconciliation.structuralCounts).reduce((sum, count) => sum + count, 0), 82);
  assert.equal(reconciliation.issues.length, 0);
});
