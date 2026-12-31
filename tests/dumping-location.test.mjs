// Regression tests for the "Dumping Location" clean output column (15th column,
// appended immediately after "Empty Datetime").
// Plain Node, no test framework or dependencies: run with
//   node tests/dumping-location.test.mjs
//
// Scope: Dumping Location is an informational pass-through of the actual source
// cell (ESG "LOKASI DUMPING", HYNC/SLNC "收货单位"), normalized with exact,
// profile-specific mappings. It must never change which rows are cleaned, any
// existing column, any validation result, or copy readiness.

import assert from "node:assert/strict";
import { createRequire } from "module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const repoRoot = path.dirname(fileURLToPath(import.meta.url)) + "/..";
globalThis.XLSX = require(path.join(repoRoot, "lib/sheetjs/xlsx.full.min.js"));

const load = (rel) => import("file://" + repoRoot + "/" + rel);
const { normalizeDumpingLocation } = await load("js/core/normalizers.js");
const { formatOutputCell } = await load("js/core/output-formatter.js");
const { rowsToTsv, OUTPUT_COLUMN_ORDER } = await load("js/core/tsv-exporter.js");
const { clean: cleanHync } = await load("js/profiles/hync/cleaner.js");
const { clean: cleanSlnc } = await load("js/profiles/slnc/cleaner.js");
const { clean: cleanEsg } = await load("js/profiles/esg/cleaner.js");
const { runPipelineOnSamples } = await import("./helpers/pipeline-harness.mjs");

const DUMPING = "Dumping Location";
const EXISTING_14 = [
  "TANGGAL", "NO. DT", "Contractor", "Shift", "Datetime", "NO.NOTA", "Type",
  "Buyer", "Net", "PILE ID", "Source", "Grade", "Loaded Datetime", "Empty Datetime",
];

// The five approved mappings: [profile, raw source value, normalized value].
const MAPPINGS = [
  ["ESG", "35万堆场", "1. 350K STOCKPILE"],
  ["ESG", "B矿区", "2. MINING AREA B"],
  ["ESG", "3号镍矿堆场", "3. STOCKPILE 3"],
  ["HYNC", "镍矿堆场B (STOCK FILE B ORE)", "STOCKPILE B"],
  ["SLNC", "STOCK FILE ORE 镍矿堆场", "ORE STOCKPILE"],
];

const CONFIG = {
  joinContractor: (dtIdRaw) => ({ contractor: "SCM", normalizedDtId: String(dtIdRaw).trim() }),
  listDt: [],
  uploadId: "fixture",
  weightIntegrityConfig: undefined,
  minimumNetWeightConfig: undefined,
};

const results = [];
const test = (name, fn) => results.push({ name, fn });

// ---------------------------------------------------------------- fixtures --
const CN_BASE_HEADERS = ["流水号", "车号", "毛重", "皮重", "净重", "毛重时间", "皮重时间", "日期", "备注", "规格"];
const cnBaseRow = (i, marker) => [
  `T${1000 + i}`, `SCM-LIM ${300 + i}`, 73350, 25100, 48250 + i,
  "2026-07-14 05:30:27", "2026-07-14 06:02:57", "2026-07-14", `${marker}02991`, "BR-C3_L10 ( NI:1.26 )",
];
// Builds a HYNC/SLNC workbook; `dumping` is the list of 收货单位 cell values
// (one per row), or null to leave the column out entirely. The column is put
// in the middle of the sheet so extraction cannot rely on a fixed position.
function cnWorkbook(marker, dumping, { header = "收货单位" } = {}) {
  const count = dumping ? dumping.length : 3;
  const rows = Array.from({ length: count }, (_, i) => cnBaseRow(i + 1, marker));
  const headers = [...CN_BASE_HEADERS];
  if (dumping) {
    headers.splice(4, 0, header);
    rows.forEach((row, i) => row.splice(4, 0, dumping[i]));
  }
  return { sheets: [{ name: "过磅明细", rows: [headers, ...rows] }] };
}

const ESG_BASE_HEADERS = [
  "NO.NOTA", "NO. DT", "TIMBANGAN ISI", "TIMBANGAN KOSONG", "TIMBANGAN BERSIH",
  "JAM TIMBANG ISI", "JAM TIMBANG KOSONG", "TANGGAL", "PILE ID", "KODE ORE",
];
const esgBaseRow = (i, nota = `N${i}`) => [
  nota, `SCM-LIM ${355 + i} DT`, 53.76, 5.0, 48.76 + i,
  "2026-07-14 07:54:00", "2026-07-14 08:46:00", "2026-07-14", "SCESG-EX-000119", "L31-21(NI:1.06)",
];
// Builds an ESG workbook with the LOKASI DUMPING column at `position`.
function esgBlock(dumping, position = 3, { header = "LOKASI DUMPING", notaPrefix = "N" } = {}) {
  const headers = [...ESG_BASE_HEADERS];
  const count = dumping ? dumping.length : 3;
  const rows = Array.from({ length: count }, (_, i) => esgBaseRow(i + 1, `${notaPrefix}${i + 1}`));
  if (dumping) {
    headers.splice(position, 0, header);
    rows.forEach((row, i) => row.splice(position, 0, dumping[i]));
  }
  return [headers, ...rows];
}
const esgWorkbook = (...blocks) => ({ sheets: [{ name: "DATA ORE", rows: blocks.flat() }] });

const CLEANERS = {
  HYNC: { clean: cleanHync, build: (dumping, opts) => cnWorkbook("SCHY", dumping, opts) },
  SLNC: { clean: cleanSlnc, build: (dumping, opts) => cnWorkbook("SCSL", dumping, opts) },
  ESG: { clean: cleanEsg, build: (dumping, opts) => esgWorkbook(esgBlock(dumping, 3, opts)) },
};
const sampleRaw = (profile) => MAPPINGS.find(([p]) => p === profile)[1];
const dumpingOf = (out) => out.cleanRows.map((r) => r[DUMPING]);

// ----------------------------------------------------------- normalizer unit --
for (const [profile, raw, normalized] of MAPPINGS) {
  test(`mapping ${profile}: "${raw}" -> "${normalized}"`, () => {
    assert.equal(normalizeDumpingLocation(raw, profile), normalized);
  });
}

test("mappings are exact per profile: another profile's raw value is never mapped", () => {
  for (const [rawProfile, raw] of MAPPINGS) {
    for (const profile of ["ESG", "HYNC", "SLNC"]) {
      if (profile === rawProfile) continue;
      assert.equal(normalizeDumpingLocation(raw, profile), raw, `${raw} under ${profile}`);
    }
  }
  assert.equal(normalizeDumpingLocation("B矿区", "UNKNOWN"), "B矿区");
  assert.equal(normalizeDumpingLocation("B矿区"), "B矿区");
});

test("unrecognized values are preserved, with no fuzzy matching", () => {
  for (const value of ["C矿区", "B矿区 2", "b矿区", "35万", "STOCKPILE B", "镍矿堆场B", "stock file ore 镍矿堆场", "ORE STOCKPILE", "constructor", "__proto__"]) {
    for (const profile of ["ESG", "HYNC", "SLNC"]) {
      assert.equal(normalizeDumpingLocation(value, profile), value, `${value} / ${profile}`);
    }
  }
  assert.equal(normalizeDumpingLocation(12345, "ESG"), "12345");
});

test("empty, blank and missing values return an empty string", () => {
  for (const value of [undefined, null, "", "   ", "\t\n", "\u00A0"]) {
    for (const profile of ["ESG", "HYNC", "SLNC"]) {
      assert.equal(normalizeDumpingLocation(value, profile), "");
    }
  }
});

test("harmless surrounding whitespace is tolerated when matching", () => {
  for (const [profile, raw, normalized] of MAPPINGS) {
    for (const padded of [` ${raw}`, `${raw} `, `  ${raw}\t`, `\u00A0${raw}\u00A0`, `\n${raw}\r\n`]) {
      assert.equal(normalizeDumpingLocation(padded, profile), normalized);
    }
  }
  // Surrounding whitespace is also trimmed from an unrecognized value.
  assert.equal(normalizeDumpingLocation("  Lokasi Baru  ", "ESG"), "Lokasi Baru");
});

test("tab / line breaks inside an unrecognized value collapse to a single space", () => {
  assert.equal(normalizeDumpingLocation("Lokasi\tBaru", "ESG"), "Lokasi Baru");
  assert.equal(normalizeDumpingLocation("Lokasi\r\nBaru\nLagi", "HYNC"), "Lokasi Baru Lagi");
  assert.equal(normalizeDumpingLocation("A\u2028B\u2029C\u0085D", "SLNC"), "A B C D");
});

// ------------------------------------------------- per-profile extraction --
for (const [profile, { clean, build }] of Object.entries(CLEANERS)) {
  const [, raw, normalized] = MAPPINGS.find(([p]) => p === profile);

  test(`${profile}: value is read from the actual source column (not its position)`, () => {
    const out = clean(build([raw, raw, raw]), CONFIG);
    assert.equal(out.cleanRows.length, 3);
    assert.deepEqual(dumpingOf(out), [normalized, normalized, normalized]);
    out.cleanRows.forEach((row) => assert.equal(formatOutputCell(row, DUMPING, "."), normalized));
  });

  test(`${profile}: unknown location keeps its original value`, () => {
    const out = clean(build(["Lokasi Tidak Dikenal", raw, "  Lokasi B  "]), CONFIG);
    assert.deepEqual(dumpingOf(out), ["Lokasi Tidak Dikenal", normalized, "Lokasi B"]);
  });

  test(`${profile}: empty cell outputs an empty string (no fabricated default)`, () => {
    const out = clean(build(["", null, "   "]), CONFIG);
    assert.equal(out.cleanRows.length, 3);
    assert.deepEqual(dumpingOf(out), ["", "", ""]);
  });

  test(`${profile}: missing source column outputs an empty string and rows still clean`, () => {
    const out = clean(build(null), CONFIG);
    assert.equal(out.cleanRows.length, 3, "column is optional: not part of required-header detection");
    assert.deepEqual(dumpingOf(out), ["", "", ""]);
    assert.equal(rowsToTsv(out.cleanRows).split("\n")[0].split("\t").length, 15);
  });

  test(`${profile}: similarly named header is not used as the source column`, () => {
    const header = profile === "ESG" ? "LOKASI DUMPING 2" : "收货单位2";
    const out = clean(build([raw, raw, raw], { header }), CONFIG);
    assert.equal(out.cleanRows.length, 3);
    assert.deepEqual(dumpingOf(out), ["", "", ""]);
  });
}

test("ESG: header lookup is case/whitespace tolerant like every other ESG header", () => {
  const out = cleanEsg(esgWorkbook(esgBlock(["B矿区"], 3, { header: " lokasi dumping " })), CONFIG);
  assert.deepEqual(dumpingOf(out), ["2. MINING AREA B"]);
});

// ------------------------------------------------------ ESG multi-block --
test("ESG repeated-header blocks: each block uses its own column position", () => {
  const block1 = esgBlock(["35万堆场", "B矿区"], 3, { notaPrefix: "A" });
  const block2 = esgBlock(["3号镍矿堆场", "未知堆场"], 9, { notaPrefix: "B" });
  const block3 = esgBlock(["B矿区"], 0, { notaPrefix: "C" });
  const out = cleanEsg(esgWorkbook(block1, block2, block3), CONFIG);
  assert.equal(out.cleanRows.length, 5);
  assert.deepEqual(
    out.cleanRows.map((r) => [r["NO.NOTA"], r[DUMPING]]),
    [
      ["A1", "1. 350K STOCKPILE"],
      ["A2", "2. MINING AREA B"],
      ["B1", "3. STOCKPILE 3"],
      ["B2", "未知堆场"],
      ["C1", "2. MINING AREA B"],
    ]
  );
});

test("ESG repeated-header blocks: a block without the column outputs empty, without bleeding values", () => {
  const withColumn = esgBlock(["B矿区", "B矿区"], 3, { notaPrefix: "A" });
  const without = esgBlock(null, 3, { notaPrefix: "B" });
  const out = cleanEsg(esgWorkbook(withColumn, without), CONFIG);
  assert.deepEqual(
    out.cleanRows.map((r) => [r["NO.NOTA"], r[DUMPING]]),
    [["A1", "2. MINING AREA B"], ["A2", "2. MINING AREA B"], ["B1", ""], ["B2", ""], ["B3", ""]]
  );
});

// -------------------------------------------- no derivation / no defaults --
test("no profile-, buyer-, pile-id- or source-based default: empty source stays empty", () => {
  for (const [profile, { clean, build }] of Object.entries(CLEANERS)) {
    const out = clean(build([""]), CONFIG);
    const row = out.cleanRows[0];
    assert.equal(row.Profile, profile);
    assert.ok(row.Buyer && row["PILE ID"], "row has buyer and pile id that a default could derive from");
    assert.equal(row[DUMPING], "");
  }
});

test("a mapped value is never inferred from the other profile's spelling", () => {
  // HYNC sheet carrying the SLNC spelling (and vice versa) is an unrecognized value.
  assert.deepEqual(dumpingOf(cleanHync(cnWorkbook("SCHY", [sampleRaw("SLNC")]), CONFIG)), [sampleRaw("SLNC")]);
  assert.deepEqual(dumpingOf(cleanSlnc(cnWorkbook("SCSL", [sampleRaw("HYNC")]), CONFIG)), [sampleRaw("HYNC")]);
});

// ----------------------------------------------- schema / existing columns --
test("schema: existing 14 columns keep order, Dumping Location is the 15th and last", () => {
  assert.deepEqual(OUTPUT_COLUMN_ORDER.slice(0, 14), EXISTING_14);
  assert.equal(OUTPUT_COLUMN_ORDER.length, 15);
  assert.equal(OUTPUT_COLUMN_ORDER[14], DUMPING);
  assert.equal(OUTPUT_COLUMN_ORDER.indexOf(DUMPING), OUTPUT_COLUMN_ORDER.length - 1);
});

for (const [profile, { clean, build }] of Object.entries(CLEANERS)) {
  test(`${profile}: existing 14 columns identical with or without the source column; rows/eligibility/tonnage unchanged`, () => {
    const raw = sampleRaw(profile);
    const withColumn = clean(build([raw, "Lokasi Baru", ""]), CONFIG);
    const without = clean(build(null), CONFIG);
    assert.equal(withColumn.cleanRows.length, without.cleanRows.length);
    assert.deepEqual(withColumn.lostRows ?? [], without.lostRows ?? []);
    assert.deepEqual(withColumn.skippedRows ?? [], without.skippedRows ?? []);
    withColumn.cleanRows.forEach((row, i) => {
      EXISTING_14.forEach((column) => {
        assert.equal(
          formatOutputCell(row, column, "."),
          formatOutputCell(without.cleanRows[i], column, "."),
          `${profile} row ${i} ${column}`
        );
      });
    });
    const net = (out) => out.cleanRows.reduce((sum, r) => sum + r.Net, 0);
    assert.equal(net(withColumn), net(without));
  });
}

test("a row's eligibility never depends on its dumping value", () => {
  for (const [, { clean, build }] of Object.entries(CLEANERS)) {
    const out = clean(build(["", "未知", "垃圾\t\n值"]), CONFIG);
    assert.equal(out.cleanRows.length, 3);
    assert.equal((out.lostRows ?? []).length, 0);
  }
});

// ------------------------------------------------------------------- TSV --
for (const [profile, { clean, build }] of Object.entries(CLEANERS)) {
  test(`${profile}: TSV has 15 columns, header matches body, Dumping Location last`, () => {
    const raw = sampleRaw(profile);
    const normalized = normalizeDumpingLocation(raw, profile);
    const out = clean(build([raw, raw]), CONFIG);
    const [header, ...body] = rowsToTsv(out.cleanRows, { includeHeader: true }).split("\n");
    assert.deepEqual(header.split("\t"), OUTPUT_COLUMN_ORDER);
    assert.equal(header.split("\t").length, 15);
    assert.equal(body.length, 2);
    body.forEach((line) => {
      const cells = line.split("\t");
      assert.equal(cells.length, 15);
      assert.equal(cells[14], normalized);
      assert.match(cells[12], /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
      assert.match(cells[13], /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    });
    // Clipboard behaviour (no header) is the same body.
    assert.equal(rowsToTsv(out.cleanRows, { includeHeader: false }), body.join("\n"));
  });

  test(`${profile}: empty and missing dumping location keep 15 TSV cells (trailing empty cell)`, () => {
    for (const dumping of [[""], null]) {
      const out = clean(build(dumping), CONFIG);
      rowsToTsv(out.cleanRows).split("\n").forEach((line) => {
        const cells = line.split("\t");
        assert.equal(cells.length, 15);
        assert.equal(cells[14], "");
      });
    }
  });

  test(`${profile}: unknown location text cannot corrupt TSV column or row boundaries`, () => {
    const hostile = ["Gudang\tBaru", "Gudang\nBaru", "Gudang\r\nBaru\r\n", "\tGudang\t\t", "A\u2028B", "Quote\"d, comma; 'x'"];
    const out = clean(build(hostile), CONFIG);
    assert.equal(out.cleanRows.length, hostile.length);
    const lines = rowsToTsv(out.cleanRows, { includeHeader: true }).split("\n");
    assert.equal(lines.length, hostile.length + 1, "exactly one line per row plus the header");
    lines.forEach((line) => assert.equal(line.split("\t").length, 15));
    assert.deepEqual(
      lines.slice(1).map((line) => line.split("\t")[14]),
      ["Gudang Baru", "Gudang Baru", "Gudang Baru", "Gudang", "A B", "Quote\"d, comma; 'x'"]
    );
    assert.ok(!rowsToTsv(out.cleanRows).includes("\r"));
  });
}

// ---------------------------------------------------- reference samples --
test("reference samples: mappings, 15-column TSV, unchanged row counts and net tonnage", async () => {
  const snapshot = await runPipelineOnSamples();
  assert.deepEqual(snapshot.columnOrder, [...EXISTING_14, DUMPING]);

  // Same reference workbooks and exact recorded totals as the offline parity gates.
  const expected = {
    ESG: [224, "1054746"],
    HYNC: [337, "14421190"],
    SLNC: [109, "4776330"],
  };
  assert.equal(snapshot.files.length, 3);
  for (const file of snapshot.files) {
    const [rows, net] = expected[file.profile];
    assert.equal(file.status, "RECONCILED");
    assert.equal(file.rawRows, rows);
    assert.equal(file.cleanRows, rows);
    assert.equal(file.cleanUnits, net);
  }

  // Raw values counted directly from the workbooks: ESG 224 x "B矿区",
  // HYNC 337 x "镍矿堆场B (STOCK FILE B ORE)", SLNC 109 x "STOCK FILE ORE 镍矿堆场".
  const expectedValue = { ESG: "2. MINING AREA B", HYNC: "STOCKPILE B", SLNC: "ORE STOCKPILE" };
  const tally = { ESG: 0, HYNC: 0, SLNC: 0 };
  for (const group of snapshot.groups) {
    group.tsvLines.forEach((line) => {
      const cells = line.split("\t");
      assert.equal(cells.length, 15);
      assert.equal(cells[14], expectedValue[group.profile]);
      tally[group.profile] += 1;
    });
  }
  assert.deepEqual(tally, { ESG: 224, HYNC: 337, SLNC: 109 });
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
