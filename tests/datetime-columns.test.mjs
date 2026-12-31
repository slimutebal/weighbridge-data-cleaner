// Regression tests for the v2.0.0 "Loaded Datetime" / "Empty Datetime" clean
// output columns.
// Plain Node, no test framework or dependencies: run with
//   node tests/datetime-columns.test.mjs
//
// Scope: the two columns are pass-through source datetimes appended at the far
// right of the clean output. They must never change which rows are cleaned,
// any existing column, or the existing date-only "Datetime" column.

import assert from "node:assert/strict";
import { createRequire } from "module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const repoRoot = path.dirname(fileURLToPath(import.meta.url)) + "/..";
globalThis.XLSX = require(path.join(repoRoot, "lib/sheetjs/xlsx.full.min.js"));

const load = (rel) => import("file://" + repoRoot + "/" + rel);
const { getSourceOwnDateTime } = await load("js/core/datetime-utils.js");
const { formatOutputCell } = await load("js/core/output-formatter.js");
const { rowsToTsv, OUTPUT_COLUMN_ORDER } = await load("js/core/tsv-exporter.js");
const { clean: cleanHync } = await load("js/profiles/hync/cleaner.js");
const { clean: cleanSlnc } = await load("js/profiles/slnc/cleaner.js");
const { clean: cleanEsg } = await load("js/profiles/esg/cleaner.js");
const { runPipelineOnSamples } = await import("./helpers/pipeline-harness.mjs");

const LOADED = "Loaded Datetime";
const EMPTY = "Empty Datetime";
const EXISTING_COLUMNS = [
  "TANGGAL", "NO. DT", "Contractor", "Shift", "Datetime", "NO.NOTA",
  "Type", "Buyer", "Net", "PILE ID", "Source", "Grade",
];
const FORMAT = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

const joinContractor = (dtIdRaw) => ({ contractor: "SCM", normalizedDtId: String(dtIdRaw).trim() });
const CONFIG = {
  joinContractor,
  listDt: [],
  uploadId: "fixture",
  weightIntegrityConfig: undefined,
  minimumNetWeightConfig: undefined,
};

// Excel serial number for a local wall-clock time (no timezone involved).
const serial = (y, mo, d, h = 0, mi = 0, s = 0) =>
  (Date.UTC(y, mo - 1, d, h, mi, s) - Date.UTC(1899, 11, 30)) / 86400000;

const results = [];
const test = (name, fn) => results.push({ name, fn });

// ---------------------------------------------------------------- fixtures --
const CN_HEADERS = ["流水号", "车号", "毛重", "皮重", "净重", "毛重时间", "皮重时间", "日期", "备注", "规格"];
function cnRow(i, loaded, empty, reportDate = "2026-07-14", marker = "SCHY") {
  return [`T${1000 + i}`, `SCM-LIM ${300 + i}`, 73350, 25100, 48250, loaded, empty, reportDate, `${marker}02991`, "BR-C3_L10 ( NI:1.26 )"];
}
const cnWorkbook = (headers, rows) => ({ sheets: [{ name: "过磅明细", rows: [headers, ...rows] }] });

const ESG_HEADERS = [
  "NO.NOTA", "NO. DT", "TIMBANGAN ISI", "TIMBANGAN KOSONG", "TIMBANGAN BERSIH",
  "JAM TIMBANG ISI", "JAM TIMBANG KOSONG", "TANGGAL", "PILE ID", "KODE ORE",
];
function esgRow(i, loaded, empty, reportDate = "2026-07-14") {
  return [`N${i}`, `SCM-LIM ${355 + i} DT`, 53.76, 5.0, 48.76, loaded, empty, reportDate, "SCESG-EX-000119", "L31-21(NI:1.06)"];
}
const esgWorkbook = (headers, rows) => ({ sheets: [{ name: "DATA ORE", rows: [headers, ...rows] }] });

const PROFILES = {
  HYNC: { run: (rows, headers = CN_HEADERS) => cleanHync(cnWorkbook(headers, rows.map((r) => r.cn)), CONFIG), make: (i, l, e, d) => ({ cn: cnRow(i, l, e, d, "SCHY") }) },
  SLNC: { run: (rows, headers = CN_HEADERS) => cleanSlnc(cnWorkbook(headers, rows.map((r) => r.cn)), CONFIG), make: (i, l, e, d) => ({ cn: cnRow(i, l, e, d, "SCSL") }) },
  ESG: { run: (rows, headers = ESG_HEADERS) => cleanEsg(esgWorkbook(headers, rows.map((r) => r.cn)), CONFIG), make: (i, l, e, d) => ({ cn: esgRow(i, l, e, d) }) },
};

// --------------------------------------------------------- pure parse helper --
test("getSourceOwnDateTime: strings, Date objects and Excel serials keep date and seconds", () => {
  const fmt = (v) => formatOutputCell({ [EMPTY]: v }, EMPTY, ".");
  assert.equal(fmt(getSourceOwnDateTime("2026-07-14 06:02:57")), "2026-07-14 06:02:57");
  assert.equal(fmt(getSourceOwnDateTime("2026/07/14 06:02:57")), "2026-07-14 06:02:57");
  assert.equal(fmt(getSourceOwnDateTime("26-05-16 08:46")), "2026-05-16 08:46:00", "ESG YY-MM-DD HH:mm");
  assert.equal(fmt(getSourceOwnDateTime(new Date(2026, 6, 14, 23, 59, 58))), "2026-07-14 23:59:58");
  assert.equal(fmt(getSourceOwnDateTime(serial(2026, 7, 14, 5, 11, 12))), "2026-07-14 05:11:12");
  assert.equal(fmt(getSourceOwnDateTime(serial(2026, 7, 15, 0, 20, 1))), "2026-07-15 00:20:01", "just after midnight");
});

test("getSourceOwnDateTime: missing, invalid and date-less values are null (never fabricated)", () => {
  for (const bad of [undefined, null, "", "   ", "abc", "20260714", 12345678901234, "2026-02-31 10:00:00",
    "2026-07-14 25:00:00", "2026-07-14 10:61:00", "06:02:57", serial(1899, 12, 30, 6, 2, 57), 0.25,
    new Date("invalid"), {}, { error: "#N/A" }]) {
    assert.equal(getSourceOwnDateTime(bad), null, `expected null for ${JSON.stringify(bad)}`);
  }
});

// --------------------------------------------------------- output integration --
test("output schema: existing 12 columns unchanged, datetime columns appended in order, then Dumping Location", () => {
  assert.deepEqual(OUTPUT_COLUMN_ORDER.slice(0, 12), EXISTING_COLUMNS);
  assert.deepEqual(OUTPUT_COLUMN_ORDER.slice(12), [LOADED, EMPTY, "Dumping Location"]);
  assert.equal(OUTPUT_COLUMN_ORDER.length, 15);
});

for (const [profile, { run, make }] of Object.entries(PROFILES)) {
  test(`${profile}: loaded/empty datetimes are extracted with source date and seconds`, () => {
    const out = run([make(1, "2026-07-14 05:30:27", "2026-07-14 06:02:57")]);
    assert.equal(out.cleanRows.length, 1);
    const row = out.cleanRows[0];
    assert.equal(formatOutputCell(row, LOADED, "."), "2026-07-14 05:30:27");
    assert.equal(formatOutputCell(row, EMPTY, "."), "2026-07-14 06:02:57");
    // The existing Datetime column is untouched: still date-only.
    assert.equal(formatOutputCell(row, "Datetime", "."), "2026-07-14");
    assert.equal(row.Datetime, row[LOADED], "Loaded Datetime retains the same source timestamp as Datetime");
  });

  test(`${profile}: TSV header/body use the same column order; new columns are last`, () => {
    const out = run([make(1, "2026-07-14 05:30:27", "2026-07-14 06:02:57")]);
    const rows = out.cleanRows.map((r) => ({ ...r, Shift: "DS" }));
    const [header, body] = rowsToTsv(rows, { includeHeader: true }).split("\n");
    const headerCells = header.split("\t");
    const bodyCells = body.split("\t");
    assert.deepEqual(headerCells, OUTPUT_COLUMN_ORDER);
    assert.equal(bodyCells.length, 15);
    assert.deepEqual(bodyCells.slice(12, 14), ["2026-07-14 05:30:27", "2026-07-14 06:02:57"]);
    // Without the header option the body is identical (clipboard behaviour kept).
    assert.equal(rowsToTsv(rows, { includeHeader: false }), body);
  });

  test(`${profile}: midnight crossover keeps each source calendar date (not the report date)`, () => {
    const out = run([make(1, "2026-07-14 23:50:10", "2026-07-15 00:20:45", "2026-07-14")]);
    const row = out.cleanRows[0];
    assert.equal(row.TANGGAL, "2026-07-14");
    assert.equal(formatOutputCell(row, LOADED, "."), "2026-07-14 23:50:10");
    assert.equal(formatOutputCell(row, EMPTY, "."), "2026-07-15 00:20:45");
  });

  test(`${profile}: Date objects and Excel numeric datetimes are supported`, () => {
    const dates = run([make(1, new Date(2026, 6, 14, 5, 30, 27), new Date(2026, 6, 14, 6, 2, 57))]).cleanRows[0];
    assert.equal(formatOutputCell(dates, LOADED, "."), "2026-07-14 05:30:27");
    assert.equal(formatOutputCell(dates, EMPTY, "."), "2026-07-14 06:02:57");
    const nums = run([make(1, serial(2026, 7, 14, 5, 30, 27), serial(2026, 7, 15, 0, 5, 9))]).cleanRows[0];
    assert.equal(formatOutputCell(nums, LOADED, "."), "2026-07-14 05:30:27");
    assert.equal(formatOutputCell(nums, EMPTY, "."), "2026-07-15 00:05:09");
  });

  test(`${profile}: missing/invalid/time-only empty datetime is blank and never changes row eligibility or other fields`, () => {
    const control = run([make(1, "2026-07-14 05:30:27", "2026-07-14 06:02:57")]);
    for (const bad of ["", "not a time", "06:02:57", "2026-02-31 06:02:57", undefined]) {
      const out = run([make(1, "2026-07-14 05:30:27", bad)]);
      assert.equal(out.cleanRows.length, 1, `row retained for empty=${JSON.stringify(bad)}`);
      assert.equal((out.lostRows ?? []).length, 0, "no new lost rows");
      const row = out.cleanRows[0];
      assert.equal(formatOutputCell(row, EMPTY, "."), "");
      assert.equal(formatOutputCell(row, LOADED, "."), "2026-07-14 05:30:27");
      const strip = ({ [EMPTY]: _e, ...rest }) => rest;
      assert.deepEqual(strip(row), strip(control.cleanRows[0]), "every other field is identical");
    }
  });

  test(`${profile}: absent empty-time column leaves Empty Datetime blank and the row eligible`, () => {
    const emptyHeader = profile === "ESG" ? "JAM TIMBANG KOSONG" : "皮重时间";
    const headers = (profile === "ESG" ? ESG_HEADERS : CN_HEADERS).map((h) => (h === emptyHeader ? "OTHER" : h));
    const out = run([make(1, "2026-07-14 05:30:27", "2026-07-14 06:02:57")], headers);
    assert.equal(out.cleanRows.length, 1);
    assert.equal(formatOutputCell(out.cleanRows[0], EMPTY, "."), "");
    assert.equal(formatOutputCell(out.cleanRows[0], LOADED, "."), "2026-07-14 05:30:27");
  });

  test(`${profile}: a row with an invalid loaded timestamp is still rejected exactly as before`, () => {
    const out = run([make(1, "garbage", "2026-07-14 06:02:57"), make(2, "2026-07-14 05:30:27", "2026-07-14 06:02:57")]);
    assert.equal(out.cleanRows.length, 1);
    assert.equal(out.cleanRows[0]["NO.NOTA"], profile === "ESG" ? "N2" : "T1002");
  });
}

// --------------------------------------------------------- reference samples --
test("reference samples: every clean row carries both datetimes in the required format", async () => {
  const snapshot = await runPipelineOnSamples();
  assert.deepEqual(snapshot.columnOrder.slice(-3, -1), [LOADED, EMPTY]);
  const expectedFirst = {
    HYNC: ["2026-05-16 05:30:27", "2026-05-16 06:02:57"],
    SLNC: ["2026-05-16 05:16:49", "2026-05-16 06:15:04"],
    ESG: ["2026-05-16 07:54:00", "2026-05-16 08:46:00"],
  };
  for (const group of snapshot.groups) {
    const cells = group.tsvLines.map((line) => line.split("\t"));
    cells.forEach((c) => {
      assert.equal(c.length, 15);
      assert.match(c[12], FORMAT);
      assert.match(c[13], FORMAT);
    });
    const [loaded, empty] = expectedFirst[group.profile];
    assert.ok(cells.some((c) => c[12] === loaded && c[13] === empty), `${group.profile}: known source row present`);
  }
});

let failed = 0;
for (const { name, fn } of results) {
  try {
    await fn();
    console.log(`PASS ${name}`);
  } catch (error) {
    failed += 1;
    console.error(`FAIL ${name}`);
    console.error(error.message || error);
  }
}
console.log(`\n${results.length - failed}/${results.length} tests passed`);
if (failed > 0) process.exit(1);
