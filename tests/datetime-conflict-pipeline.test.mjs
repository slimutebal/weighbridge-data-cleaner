// End-to-end regression for Weighing Datetime Integrity (v2.0.0): runs the
// REAL cleaning pipeline on the repo's reference workbooks (read-only, never
// written back) and on an in-memory copy of the HYNC workbook in which ONE
// source row's Empty (tare) time is moved before its Loaded time.
//
// Verifies the new validation changes readiness only — never row counts, lost
// rows, tonnage, groups, or any clean TSV cell other than the one source
// timestamp that was deliberately edited in the in-memory copy.
// Run with: node tests/datetime-conflict-pipeline.test.mjs

import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { installPipelineEnvironment, repoRoot } from "./helpers/pipeline-harness.mjs";

installPipelineEnvironment({});
const load = (rel) => import("file://" + path.resolve(repoRoot, rel).replace(/\\/g, "/"));
const { runCleaning } = await load("js/core/cleaning-orchestrator.js");
const { rowsToTsv } = await load("js/core/tsv-exporter.js");
const store = await load("js/core/datetime-conflict-store.js");
const { getEffectiveValidation, getGroupReadiness } = await load("js/ui/group-readiness.js");
const { getGroupKey } = await load("js/core/group-key.js");
const { READINESS, computeGroupReadiness } = await load("js/core/readiness.js");

const SAMPLES = [
  "samples/hync/16-05-2026 PAGI B.xlsx",
  "samples/slnc/16-05-2026 PAGI B SLNC.xlsx",
  "samples/esg/(Data Timbangan Ore 16 Mei  2026) DAY SHIFT.xlsx",
];
const HYNC = SAMPLES[0];

const originalBytes = new Map();
for (const rel of SAMPLES) originalBytes.set(rel, await fs.readFile(path.join(repoRoot, rel)));

const asFile = (rel, buf) => ({
  name: path.basename(rel),
  arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
});

// Edits ONE cell in an in-memory copy; the file on disk is never touched.
function editedHyncBuffer() {
  const wb = globalThis.XLSX.read(originalBytes.get(HYNC), { type: "buffer", cellDates: false });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const range = globalThis.XLSX.utils.decode_range(sheet["!ref"]);
  let headerRow = -1;
  let emptyCol = -1;
  for (let r = range.s.r; r <= range.e.r && headerRow < 0; r += 1) {
    for (let c = range.s.c; c <= range.e.c; c += 1) {
      const cell = sheet[globalThis.XLSX.utils.encode_cell({ r, c })];
      if (cell && String(cell.v).trim() === "皮重时间") { headerRow = r; emptyCol = c; break; }
    }
  }
  assert.ok(headerRow >= 0, "found 皮重时间 header");
  const address = globalThis.XLSX.utils.encode_cell({ r: headerRow + 1, c: emptyCol });
  const before = sheet[address] ? String(sheet[address].v) : null;
  sheet[address] = { t: "s", v: "2026-05-15 01:00:00" };
  return { buffer: Buffer.from(globalThis.XLSX.write(wb, { type: "buffer", bookType: "xlsx" })), address, before };
}

const run = (entries) =>
  runCleaning(entries.map(({ rel, buf }) => ({ file: asFile(rel, buf), bucket: "DS" })));
const snapshot = (result) =>
  result.groups
    .map((g) => ({
      key: getGroupKey(g),
      rows: g.rows.length,
      lost: g.validation.lostRowCount,
      rawRows: g.validation.rawRowCount,
      tonnage: JSON.stringify(g.reconciliation?.totals ?? g.reconciliation?.tonnage ?? null),
      tsv: rowsToTsv(g.rows, { includeHeader: false, decimalSeparator: "." }),
    }))
    .sort((a, b) => a.key.localeCompare(b.key));

const results = [];
const test = (name, fn) => results.push({ name, fn });

const baselineEntries = SAMPLES.map((rel) => ({ rel, buf: originalBytes.get(rel) }));
const baseline = await run(baselineEntries);
const { buffer: editedBuf, address, before } = editedHyncBuffer();
const edited = await run([{ rel: HYNC, buf: editedBuf }, ...baselineEntries.slice(1)]);

test("reference workbooks: no datetime conflicts, no readiness change vs. v2.0.0 baseline", () => {
  assert.equal(baseline.groups.length, 3);
  for (const group of baseline.groups) {
    assert.equal(group.validation.datetimeConflictCount, 0, group.profile);
    assert.equal(group.validation.datetimeNotVerifiableCount, 0, group.profile);
    // Readiness is identical to what it would be without the datetime category.
    const readiness = getGroupReadiness(group);
    assert.equal(readiness.datetimeConflictBlockingCount, 0, group.profile);
    assert.equal(readiness.status, computeGroupReadiness({ ...group.validation, datetimeConflictCount: 0 }).status, `${group.profile} readiness unchanged`);
  }
});

test("edited copy: exactly one conflict in HYNC, none elsewhere", () => {
  const counts = Object.fromEntries(edited.groups.map((g) => [g.profile, g.validation.datetimeConflictCount]));
  assert.deepEqual(counts, { ESG: 0, HYNC: 1, SLNC: 0 });
  assert.ok(address && before !== undefined);
});

test("edited copy: counts, lost rows, tonnage, groups unchanged; only the edited timestamp differs in the TSV", () => {
  const a = snapshot(baseline);
  const b = snapshot(edited);
  assert.deepEqual(b.map((g) => g.key), a.map((g) => g.key), "grouping");
  let changedCells = 0;
  a.forEach((ga, i) => {
    const gb = b[i];
    assert.equal(gb.rows, ga.rows, `${ga.key} clean row count`);
    assert.equal(gb.rawRows, ga.rawRows, `${ga.key} raw row count`);
    assert.equal(gb.lost, ga.lost, `${ga.key} lost rows`);
    assert.equal(gb.tonnage, ga.tonnage, `${ga.key} tonnage`);
    const la = ga.tsv.split("\n");
    const lb = gb.tsv.split("\n");
    assert.equal(lb.length, la.length);
    la.forEach((line, n) => {
      const ca = line.split("\t");
      const cb = lb[n].split("\t");
      assert.equal(cb.length, 14);
      ca.forEach((cell, col) => {
        if (cell !== cb[col]) {
          changedCells += 1;
          assert.equal(col, 13, "only the Empty Datetime column may differ");
          assert.equal(cb[col], "2026-05-15 01:00:00");
        }
      });
    });
  });
  assert.equal(changedCells, 1);
});

test("edited copy: HYNC blocks, other profiles unaffected; confirming clears only the datetime blocker; revoke restores it", () => {
  store.startNewRun();
  const hync = edited.groups.find((g) => g.profile === "HYNC");
  const slnc = edited.groups.find((g) => g.profile === "SLNC");
  const baseHyncStatus = getGroupReadiness(baseline.groups.find((g) => g.profile === "HYNC")).status;
  assert.equal(getGroupReadiness(hync).status, READINESS.ACTION_REQUIRED);
  assert.equal(getGroupReadiness(slnc).status, getGroupReadiness(baseline.groups.find((g) => g.profile === "SLNC")).status);

  const row = hync.validation.datetimeConflictRows[0];
  const keyFields = store.datetimeConflictKeyFields(getGroupKey(hync), row);
  assert.ok(row._sourceUploadId && row._sourceRowId, "real pipeline rows carry source identity");
  assert.ok(store.approveDatetimeConflict({ ...keyFields, confirmedBy: "Op", confirmationReference: "WA-1", confirmedAt: new Date().toISOString() }));
  const eff = getEffectiveValidation(hync);
  assert.equal(eff.unresolvedDatetimeConflictCount, 0);
  assert.equal(eff.confirmedDatetimeConflictCount, 1);
  assert.equal(getGroupReadiness(hync).status, baseHyncStatus === READINESS.READY ? READINESS.READY_WITH_INFO : baseHyncStatus);

  store.revokeDatetimeConflict(keyFields);
  assert.equal(getGroupReadiness(hync).status, READINESS.ACTION_REQUIRED);
});

test("source workbooks on disk are byte-identical to what was read (never modified)", async () => {
  for (const rel of SAMPLES) {
    const now = await fs.readFile(path.join(repoRoot, rel));
    assert.ok(now.equals(originalBytes.get(rel)), rel);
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
    console.error(error.stack || error.message || error);
  }
}
console.log(`\n${results.length - failed}/${results.length} tests passed`);
if (failed > 0) process.exit(1);
