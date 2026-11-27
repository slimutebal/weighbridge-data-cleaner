// Regression tests for the ESG Buyer GEN rule (v1.3.1).
// Plain Node, no test framework or dependencies: run with
//   node tests/esg-buyer-gen.test.mjs
// deriveBuyerEsg() in js/core/normalizers.js now maps exact SCGEN-<digits>
// PILE IDs to Buyer "GEN"; the existing HYNC/ESG/MEIM/QMB rules and the ESG
// fallback are unchanged. Like tests/esg-kode-ore-fullwidth.test.mjs, the
// pipeline-integration section builds workbook.sheets[0].rows directly (the
// shape js/core/excel-reader.js produces) rather than round-tripping
// through SheetJS.

import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs/promises";

const repoRoot = path.dirname(fileURLToPath(import.meta.url)) + "/..";

const { deriveBuyerEsg, deriveBuyerHyncSlnc } = await import(
  "file://" + repoRoot + "/js/core/normalizers.js"
);
const { clean: cleanEsg } = await import("file://" + repoRoot + "/js/profiles/esg/cleaner.js");
const { classifyShift } = await import("file://" + repoRoot + "/js/core/shift-classifier.js");
const { rowsToTsv, OUTPUT_COLUMN_ORDER } = await import(
  "file://" + repoRoot + "/js/core/tsv-exporter.js"
);

const APP_CONFIG = JSON.parse(
  await fs.readFile(path.join(repoRoot, "config/app-config.json"), "utf8")
);
const SHIFT_RULES = JSON.parse(
  await fs.readFile(path.join(repoRoot, "config/shift-rules.json"), "utf8")
);

// --- A. New GEN Buyer -------------------------------------------------------
for (const pileId of ["SCGEN-00001", "SCGEN-00002", "SCGEN-00003", "SCGEN-123456", "scgen-00001", " SCGEN-00001 "]) {
  assert.equal(deriveBuyerEsg(pileId), "GEN", `expected GEN for ${JSON.stringify(pileId)}`);
}
console.log("PASS: SCGEN-<digits> (any case, surrounding whitespace) -> GEN");

// --- B. Existing Buyers preserved -------------------------------------------
// SCESG-EX-000119 is the real ESG PILE ID in samples/esg; SCHY-02687 /
// SCHY02991 are real HYNC PILE IDs used by the HYNC tests. No real MEIM/QMB
// PILE IDs exist in the repo, so those cases exercise the documented
// contract (docs/CLEANING_LOGIC_SPEC.md: contains "MEIM"/"QMB").
{
  assert.equal(deriveBuyerEsg("SCHY-02687"), "HYNC");
  assert.equal(deriveBuyerEsg("SCHY02991"), "HYNC");
  assert.equal(deriveBuyerEsg("SCESG-EX-000119"), "ESG");
  assert.equal(deriveBuyerEsg("MEIM"), "MEIM");
  assert.equal(deriveBuyerEsg("QMB"), "QMB");
  assert.equal(deriveBuyerEsg(""), "ESG");
  assert.equal(deriveBuyerEsg(undefined), "ESG");
  console.log("PASS: existing HYNC/ESG/MEIM/QMB mappings and ESG fallback unchanged");
}

// --- C. Malformed / unrelated GEN-like IDs keep the fallback ----------------
for (const pileId of ["SCGEN-", "SCGEN-ABC", "XSCGEN-00001", "SCGEN00001", "SCGEN-00001X", "GEN-00001"]) {
  assert.equal(deriveBuyerEsg(pileId), "ESG", `expected ESG fallback for ${JSON.stringify(pileId)}`);
}
console.log("PASS: malformed/embedded SCGEN variants do not produce GEN");

// The rule is ESG-only: HYNC/SLNC buyer derivation is untouched.
assert.equal(deriveBuyerHyncSlnc("SCGEN-00001"), "SLNC");
assert.equal(deriveBuyerHyncSlnc("SCHY-02687"), "HYNC");
console.log("PASS: deriveBuyerHyncSlnc() unaffected by the GEN rule");

// --- D. ESG pipeline integration --------------------------------------------
const ESG_HEADERS = [
  "NO.NOTA",
  "NO. DT",
  "TIMBANGAN ISI",
  "TIMBANGAN KOSONG",
  "TIMBANGAN BERSIH",
  "JAM TIMBANG ISI",
  "TANGGAL",
  "PILE ID",
  "KODE ORE",
];

function joinContractor(dtIdRaw) {
  return { contractor: "SCM", normalizedDtId: String(dtIdRaw).trim() };
}

const { buildSourceLedger } = await import("../js/core/source-ledger.js");
const { reconcileFile } = await import("../js/core/reconciliation.js");

function runEsgSingleRow(pileId) {
  const row = [
    "NOTA-GEN-1",
    "SCM-LIM 355 DT",
    53.76,
    5.0,
    48.76,
    "2026-07-14 07:54:00",
    "2026-07-14",
    pileId,
    "L31-21(NI:1.06)",
  ];
  const workbook = { sheets: [{ name: "DATA ORE", rows: [ESG_HEADERS, row] }] };
  const ledger = buildSourceLedger(workbook.sheets[0], "ESG", "fixture", "fixture.xlsx");
  const result = cleanEsg(workbook, {
    joinContractor,
    listDt: [],
    uploadId: "fixture",
    weightIntegrityConfig: APP_CONFIG.weightIntegrity,
    minimumNetWeightConfig: APP_CONFIG.minimumNetWeight,
  });
  return { ...result, issues: reconcileFile(ledger, result.cleanRows).issues };
}

{
  const gen = runEsgSingleRow("SCGEN-00001");
  const control = runEsgSingleRow("SCESG-EX-000119");

  assert.equal(gen.cleanRows.length, 1, "SCGEN row must be retained");
  assert.deepEqual(gen.issues, [], "the source ledger reports no losses or other integrity issues");

  const row = gen.cleanRows[0];
  assert.equal(row.Buyer, "GEN");
  assert.equal(row["PILE ID"], "SCGEN-00001");
  assert.equal(row.Net, 48.76);
  assert.equal(row["NO.NOTA"], "NOTA-GEN-1");
  assert.equal(row.Source, "L31_21");
  assert.equal(row.Grade, "NI:1.06");
  assert.equal(row.Contractor, "SCM");
  assert.equal(row["NO. DT"], "SCM-LIM 355 DT");
  assert.equal(row.TANGGAL, control.cleanRows[0].TANGGAL);
  assert.equal(
    classifyShift(row._timestamp, "ESG", SHIFT_RULES),
    classifyShift(control.cleanRows[0]._timestamp, "ESG", SHIFT_RULES)
  );

  // Type is still derived from the PILE ID by the unchanged deriveType()
  // rule (contains "EX" -> EXW, otherwise DAP), so it legitimately differs
  // from the SCESG-EX control.
  assert.equal(row.Type, "DAP");
  assert.equal(control.cleanRows[0].Type, "EXW");

  // Every field other than Buyer / PILE ID / Type matches the identical row
  // with a legacy ESG PILE ID, including weight-integrity and low-net
  // metadata.
  const strip = ({ Buyer, "PILE ID": _p, Type, ...rest }) => rest;
  assert.deepEqual(strip(row), strip(control.cleanRows[0]));
  assert.equal(control.cleanRows[0].Buyer, "ESG");
  console.log("PASS: ESG pipeline row with SCGEN-00001 -> Buyer GEN, all other fields unchanged");

  // TSV schema/column order unchanged; only the Buyer, PILE ID and Type
  // cells differ.
  const asOutput = (r) => ({ ...r, Shift: "DS" });
  const genTsv = rowsToTsv([asOutput(row)], { includeHeader: true }).split("\n");
  const controlTsv = rowsToTsv([asOutput(control.cleanRows[0])], { includeHeader: true }).split("\n");
  assert.equal(genTsv[0], OUTPUT_COLUMN_ORDER.join("\t"));
  const genCells = genTsv[1].split("\t");
  const controlCells = controlTsv[1].split("\t");
  assert.equal(genCells.length, OUTPUT_COLUMN_ORDER.length);
  OUTPUT_COLUMN_ORDER.forEach((column, i) => {
    if (column === "Buyer") assert.equal(genCells[i], "GEN");
    else if (column === "PILE ID") assert.equal(genCells[i], "SCGEN-00001");
    else if (column === "Type") assert.equal(genCells[i], "DAP");
    else assert.equal(genCells[i], controlCells[i], `TSV column ${column} changed`);
  });
  console.log("PASS: TSV output schema and column order unchanged for GEN rows");
}

console.log("All esg-buyer-gen tests passed.");
