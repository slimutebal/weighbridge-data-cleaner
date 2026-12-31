// Regression tests for Weighing Datetime Integrity Validation (v2.0.0):
// the "Weighing Datetime Conflict" category (Loaded Datetime later than Empty
// Datetime), its session-scoped operator confirmation, readiness/copy gating,
// and the Contact Weighbridge clarification message.
// Plain Node, no test framework or dependencies: run with
//   node tests/datetime-conflict.test.mjs
//
// Scope: validation + exception handling only. The clean-data schema, values,
// row counts and tonnage must be untouched by any of it.

import assert from "node:assert/strict";
import { createRequire } from "module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const repoRoot = path.dirname(fileURLToPath(import.meta.url)) + "/..";
globalThis.XLSX = require(path.join(repoRoot, "lib/sheetjs/xlsx.full.min.js"));
// i18n reads/writes localStorage; a tiny in-memory stand-in is enough.
const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
};

const load = (rel) => import("file://" + repoRoot + "/" + rel);
const { compareWeighingDatetimes, classifyWeighingDatetimeRow, buildClarificationMessage, DATETIME_PAIR_STATUS } =
  await load("js/core/weighing-datetime.js");
const { computeGroupValidation } = await load("js/core/validation-engine.js");
const { computeGroupReadiness, READINESS, isCopyScopeBlocked } = await load("js/core/readiness.js");
const store = await load("js/core/datetime-conflict-store.js");
const lowNetStore = await load("js/core/low-net-weight-store.js");
const weightStore = await load("js/core/weight-exception-store.js");
const { getEffectiveValidation, getGroupReadiness } = await load("js/ui/group-readiness.js");
const { buildBlockingSummaryText } = await load("js/ui/group-status-presentation.js");
const { rowsToTsv, OUTPUT_COLUMN_ORDER } = await load("js/core/tsv-exporter.js");
const { getGroupKey } = await load("js/core/group-key.js");
const { clean: cleanHync } = await load("js/profiles/hync/cleaner.js");
const { clean: cleanSlnc } = await load("js/profiles/slnc/cleaner.js");
const { clean: cleanEsg } = await load("js/profiles/esg/cleaner.js");
const i18n = await load("js/ui/i18n.js");

const LOADED = "Loaded Datetime";
const EMPTY = "Empty Datetime";
const d = (y, mo, da, h = 0, mi = 0, s = 0) => new Date(y, mo - 1, da, h, mi, s);

const joinContractor = (dtIdRaw) => ({ contractor: "SCM", normalizedDtId: String(dtIdRaw).trim() });
const CONFIG = { joinContractor, listDt: [], uploadId: "up-1", weightIntegrityConfig: undefined, minimumNetWeightConfig: undefined };

const CN_HEADERS = ["流水号", "车号", "毛重", "皮重", "净重", "毛重时间", "皮重时间", "日期", "备注", "规格"];
const cnRow = (i, loaded, empty, marker, dt = `SCM-LIM ${300 + i}`, nota = `T${1000 + i}`) =>
  [nota, dt, 73350, 25100, 48250, loaded, empty, "2026-07-14", `${marker}02991`, "BR-C3_L10 ( NI:1.26 )"];
const ESG_HEADERS = [
  "NO.NOTA", "NO. DT", "TIMBANGAN ISI", "TIMBANGAN KOSONG", "TIMBANGAN BERSIH",
  "JAM TIMBANG ISI", "JAM TIMBANG KOSONG", "TANGGAL", "PILE ID", "KODE ORE",
];
const esgRow = (i, loaded, empty, dt = `SCM-LIM ${355 + i} DT`, nota = `N${i}`) =>
  [nota, dt, 53.76, 5.0, 48.76, loaded, empty, "2026-07-14", "SCESG-EX-000119", "L31-21(NI:1.06)"];

const PROFILES = {
  HYNC: { run: (rows) => cleanHync({ sheets: [{ name: "过磅明细", rows: [CN_HEADERS, ...rows] }] }, CONFIG), make: (i, l, e, dt, nota) => cnRow(i, l, e, "SCHY", dt, nota) },
  SLNC: { run: (rows) => cleanSlnc({ sheets: [{ name: "过磅明细", rows: [CN_HEADERS, ...rows] }] }, CONFIG), make: (i, l, e, dt, nota) => cnRow(i, l, e, "SCSL", dt, nota) },
  ESG: { run: (rows) => cleanEsg({ sheets: [{ name: "DATA ORE", rows: [ESG_HEADERS, ...rows] }] }, CONFIG), make: (i, l, e, dt, nota) => esgRow(i, l, e, dt, nota) },
};

// Builds a cleaning group exactly like cleaning-orchestrator does (declared
// bucket as Shift, validation computed once from the rows).
function buildGroup(profile, rows, bucket = "DS", date = "2026-07-14") {
  rows.forEach((row) => {
    row.Shift = bucket;
    row._detectedShift = bucket;
    row._sourceFilename = "fixture.xlsx";
  });
  const group = { profile, date, bucket, rows, sourceFiles: new Set(["fixture.xlsx"]), fileIssueIds: new Set() };
  group.validation = computeGroupValidation(group);
  return group;
}

function fresh() {
  store.startNewRun();
  lowNetStore.startNewRun();
  weightStore.startNewRun();
}

const approve = (group, row, overrides = {}) =>
  store.approveDatetimeConflict({
    ...store.datetimeConflictKeyFields(getGroupKey(group), row),
    confirmedBy: "Operator A",
    confirmationReference: "WA ref 123",
    confirmedAt: new Date().toISOString(),
    ...overrides,
  });

const results = [];
const test = (name, fn) => results.push({ name, fn });

// ------------------------------------------------------------- pure rule --
test("rule: the six specified examples", () => {
  const S = DATETIME_PAIR_STATUS;
  assert.equal(compareWeighingDatetimes(d(2026, 12, 17, 8, 0), d(2026, 12, 17, 8, 15)), S.VALID);
  assert.equal(compareWeighingDatetimes(d(2026, 12, 17, 8, 30), d(2026, 12, 17, 8, 15)), S.CONFLICT);
  assert.equal(compareWeighingDatetimes(d(2026, 12, 17, 23, 50), d(2026, 12, 18, 0, 15)), S.VALID, "midnight crossover");
  assert.equal(compareWeighingDatetimes(d(2026, 12, 18, 0, 15), d(2026, 12, 17, 23, 50)), S.CONFLICT, "reversed dates");
  assert.equal(compareWeighingDatetimes(d(2026, 12, 17, 9, 0), d(2026, 12, 17, 9, 0)), S.VALID, "identical");
  assert.equal(compareWeighingDatetimes(d(2026, 12, 17, 9, 0), null), S.NOT_VERIFIABLE);
});

test("rule: missing / invalid either side is not verifiable (never VALID, never CONFLICT)", () => {
  const S = DATETIME_PAIR_STATUS;
  const ok = d(2026, 12, 17, 9, 0);
  for (const bad of [null, undefined, "", "2026-12-17 09:00:00", new Date("invalid"), 12345]) {
    assert.equal(compareWeighingDatetimes(bad, ok), S.NOT_VERIFIABLE, `loaded=${String(bad)}`);
    assert.equal(compareWeighingDatetimes(ok, bad), S.NOT_VERIFIABLE, `empty=${String(bad)}`);
  }
  assert.equal(compareWeighingDatetimes(null, null), S.NOT_VERIFIABLE);
});

test("rule: compares instants, not display strings (one-second difference, date boundary)", () => {
  const S = DATETIME_PAIR_STATUS;
  assert.equal(compareWeighingDatetimes(d(2026, 12, 17, 9, 0, 1), d(2026, 12, 17, 9, 0, 0)), S.CONFLICT);
  // String order would say "2026-12-9" > "2026-12-10"; instants say valid.
  assert.equal(compareWeighingDatetimes(d(2026, 12, 9, 23, 0), d(2026, 12, 10, 1, 0)), S.VALID);
  assert.equal(compareWeighingDatetimes(d(2026, 12, 31, 23, 59, 59), d(2027, 1, 1, 0, 0, 0)), S.VALID, "year boundary");
});

// ----------------------------------------------------------- per profile --
for (const [profile, { run, make }] of Object.entries(PROFILES)) {
  test(`${profile}: validation classifies valid / conflict / midnight / identical / missing / invalid`, () => {
    const out = run([
      make(1, "2026-07-14 08:00:00", "2026-07-14 08:15:00"), // valid
      make(2, "2026-07-14 08:30:00", "2026-07-14 08:15:00"), // conflict
      make(3, "2026-07-14 23:50:00", "2026-07-15 00:15:00"), // valid midnight crossover
      make(4, "2026-07-15 00:15:00", "2026-07-14 23:50:00"), // conflict, reversed dates
      make(5, "2026-07-14 09:00:00", "2026-07-14 09:00:00"), // valid identical
      make(6, "2026-07-14 09:00:00", ""), // blank empty
      make(7, "2026-07-14 09:00:00", "garbage"), // invalid empty
    ]);
    assert.equal(out.cleanRows.length, 7, "no row is removed because of the datetime check");
    const statuses = out.cleanRows.map(classifyWeighingDatetimeRow);
    const S = DATETIME_PAIR_STATUS;
    assert.deepEqual(statuses, [S.VALID, S.CONFLICT, S.VALID, S.CONFLICT, S.VALID, S.NOT_VERIFIABLE, S.NOT_VERIFIABLE]);

    const group = buildGroup(profile, out.cleanRows);
    assert.equal(group.validation.datetimeConflictCount, 2);
    assert.equal(group.validation.datetimeConflictRows.length, 2);
    assert.equal(group.validation.datetimeNotVerifiableCount, 2);
    assert.equal(group.validation.cleanRowCount, 7);
  });

  test(`${profile}: validation never alters the clean row or its datetimes`, () => {
    const out = run([make(1, "2026-07-14 08:30:00", "2026-07-14 08:15:00")]);
    const row = out.cleanRows[0];
    const tsvBefore = rowsToTsv([{ ...row, Shift: "DS" }]);
    buildGroup(profile, [row]);
    assert.equal(row[LOADED].getTime(), d(2026, 7, 14, 8, 30).getTime());
    assert.equal(row[EMPTY].getTime(), d(2026, 7, 14, 8, 15).getTime(), "timestamps are not swapped");
    assert.equal(rowsToTsv([row]), tsvBefore, "TSV unchanged by validation");
  });
}

// ---------------------------------------------- readiness & copy gating --
function hyncGroup(specs, bucket = "DS") {
  const out = PROFILES.HYNC.run(specs.map(([l, e, dt, nota], i) => PROFILES.HYNC.make(i + 1, l, e, dt, nota)));
  return buildGroup("HYNC", out.cleanRows, bucket);
}
const CONFLICT = ["2026-07-14 08:30:00", "2026-07-14 08:15:00"];
const OK = ["2026-07-14 08:00:00", "2026-07-14 08:15:00"];

test("readiness: clean baseline group is READY; no conflict adds no restriction", () => {
  fresh();
  const group = hyncGroup([OK, OK]);
  assert.equal(getGroupReadiness(group).status, READINESS.READY);
  assert.equal(getGroupReadiness(group).blocking, false);
});

test("readiness: not-verifiable pairs are informational only and never block", () => {
  fresh();
  const group = hyncGroup([OK, ["2026-07-14 08:00:00", ""]]);
  assert.equal(group.validation.datetimeNotVerifiableCount, 1);
  assert.equal(getGroupReadiness(group).status, READINESS.READY);
  assert.equal(getEffectiveValidation(group).unresolvedDatetimeConflictCount, 0);
});

test("readiness: an unresolved conflict makes the group ACTION_REQUIRED and blocks copy scopes", () => {
  fresh();
  const group = hyncGroup([OK, CONFLICT]);
  const readiness = getGroupReadiness(group);
  assert.equal(readiness.status, READINESS.ACTION_REQUIRED);
  assert.equal(readiness.blocking, true);
  assert.equal(readiness.datetimeConflictBlockingCount, 1);
  const result = { groups: [group], fileErrors: [], files: [] };
  const blocked = (g) => getGroupReadiness(g).blocking;
  assert.equal(isCopyScopeBlocked(result, null, blocked), true, "Copy All blocked");
  assert.equal(isCopyScopeBlocked(result, "HYNC", blocked), true, "Copy This Profile blocked");
  assert.match(buildBlockingSummaryText(getEffectiveValidation(group)), /1 weighing datetime conflict/);
});

test("readiness: raw validation without confirmations still blocks (no approval layer applied)", () => {
  fresh();
  const group = hyncGroup([CONFLICT]);
  assert.equal(computeGroupReadiness(group.validation).status, READINESS.ACTION_REQUIRED);
});

test("confirmation: empty / whitespace-only / missing reason is rejected and stores nothing", () => {
  fresh();
  const group = hyncGroup([CONFLICT]);
  const row = group.validation.datetimeConflictRows[0];
  assert.equal(approve(group, row, { confirmationReference: "" }), null);
  assert.equal(approve(group, row, { confirmationReference: "   " }), null);
  assert.equal(approve(group, row, { confirmationReference: undefined }), null);
  assert.equal(getEffectiveValidation(group).confirmedDatetimeConflictCount, 0);
  assert.equal(getGroupReadiness(group).status, READINESS.ACTION_REQUIRED);
});

test("confirmation: \"confirmed by\" is optional; the reason alone is enough", () => {
  fresh();
  const group = hyncGroup([CONFLICT, CONFLICT]);
  const [a, b] = group.validation.datetimeConflictRows;
  assert.ok(approve(group, a, { confirmedBy: "" }));
  assert.ok(approve(group, b, { confirmedBy: undefined }));
  assert.equal(getEffectiveValidation(group).confirmedDatetimeConflictCount, 2);
  const stored = store.getDatetimeConflictApproval(store.datetimeConflictKeyFields(getGroupKey(group), a));
  assert.equal(stored.confirmedBy, "");
  assert.equal(stored.confirmationReference, "WA ref 123");
});

test("confirmation: resolves only the selected row; READY_WITH_INFO once all are confirmed", () => {
  fresh();
  const group = hyncGroup([CONFLICT, CONFLICT, OK]);
  const [a, b] = group.validation.datetimeConflictRows;
  assert.ok(approve(group, a));
  let eff = getEffectiveValidation(group);
  assert.equal(eff.totalDatetimeConflictCount, 2);
  assert.equal(eff.unresolvedDatetimeConflictCount, 1);
  assert.equal(eff.confirmedDatetimeConflictCount, 1);
  assert.equal(getGroupReadiness(group).status, READINESS.ACTION_REQUIRED, "one still unresolved");
  assert.ok(store.getDatetimeConflictApproval(store.datetimeConflictKeyFields(getGroupKey(group), a)));
  assert.equal(store.getDatetimeConflictApproval(store.datetimeConflictKeyFields(getGroupKey(group), b)), null);

  assert.ok(approve(group, b, { confirmationReference: "Email 2026-12-17" }));
  eff = getEffectiveValidation(group);
  assert.equal(eff.unresolvedDatetimeConflictCount, 0);
  assert.equal(eff.confirmedDatetimeConflictCount, 2);
  assert.equal(eff.totalDatetimeConflictCount, 2, "confirmed conflicts stay counted/visible");
  assert.equal(eff.datetimeConflictCount, 2, "raw count is never reduced");
  const readiness = getGroupReadiness(group);
  assert.equal(readiness.status, READINESS.READY_WITH_INFO);
  assert.equal(readiness.blocking, false);
  const blocked = (g) => getGroupReadiness(g).blocking;
  assert.equal(isCopyScopeBlocked({ groups: [group], fileErrors: [], files: [] }, "HYNC", blocked), false);
});

test("confirmation: original datetimes, clean values and TSV are unchanged by confirming", () => {
  fresh();
  const group = hyncGroup([CONFLICT, OK]);
  const tsvBefore = rowsToTsv(group.rows);
  const snapshot = group.rows.map((r) => [r[LOADED].getTime(), r[EMPTY].getTime()]);
  const countBefore = group.rows.length;
  group.validation.datetimeConflictRows.forEach((row) => assert.ok(approve(group, row)));
  assert.equal(rowsToTsv(group.rows), tsvBefore);
  assert.deepEqual(group.rows.map((r) => [r[LOADED].getTime(), r[EMPTY].getTime()]), snapshot);
  assert.equal(group.rows.length, countBefore, "conflicting row stays in the output");
  assert.equal(OUTPUT_COLUMN_ORDER.length, 14);
  assert.ok(!JSON.stringify(OUTPUT_COLUMN_ORDER).match(/confirm|status|reason/i), "no status/reason output column");
  assert.equal(rowsToTsv(group.rows).split("\n")[0].split("\t").length, 14);
});

test("confirmation: other blocking issues keep blocking, and other issues are not suppressed", () => {
  fresh();
  const group = hyncGroup([CONFLICT, OK]);
  group.rows[1].Source = ""; // an unrelated blocking issue (Missing Source)
  group.validation = computeGroupValidation(group);
  approve(group, group.validation.datetimeConflictRows[0]);
  const eff = getEffectiveValidation(group);
  assert.equal(eff.unresolvedDatetimeConflictCount, 0);
  assert.equal(eff.missingSourceCount, 1);
  assert.equal(getGroupReadiness(group).status, READINESS.ACTION_REQUIRED, "missing Source still blocks");
});

test("confirmation: datetime confirmations are separate from weight / low-net confirmations", () => {
  fresh();
  const group = hyncGroup([CONFLICT]);
  const row = group.validation.datetimeConflictRows[0];
  const dKey = store.datetimeConflictKeyFields(getGroupKey(group), row);
  assert.ok(approve(group, row));
  assert.equal(weightStore.getApprovalsForGroup(getGroupKey(group)).length, 0);
  assert.equal(lowNetStore.getLowNetApprovalsForGroup(getGroupKey(group)).length, 0);
  // Starting a new weight / low-net run must not clear datetime confirmations.
  weightStore.startNewRun();
  lowNetStore.startNewRun();
  assert.ok(store.getDatetimeConflictApproval(dKey));
});

test("revocation restores the blocking condition immediately", () => {
  fresh();
  const group = hyncGroup([CONFLICT]);
  const row = group.validation.datetimeConflictRows[0];
  approve(group, row);
  assert.equal(getGroupReadiness(group).status, READINESS.READY_WITH_INFO);
  store.revokeDatetimeConflict(store.datetimeConflictKeyFields(getGroupKey(group), row));
  assert.equal(getGroupReadiness(group).status, READINESS.ACTION_REQUIRED);
  assert.equal(getEffectiveValidation(group).unresolvedDatetimeConflictCount, 1);
  // Revoking something never confirmed (or a key-less row) is a harmless no-op.
  store.revokeDatetimeConflict({ groupId: "x" });
});

// ----------------------------------------------------- identity & lifecycle --
test("identity: duplicate NO.NOTA / NO. DT on different source rows never share a confirmation", () => {
  fresh();
  const same = ["DUP-1", "SCM-LIM 999"];
  const group = hyncGroup([
    [...CONFLICT, same[1], same[0]],
    [...CONFLICT, same[1], same[0]],
  ]);
  const [a, b] = group.validation.datetimeConflictRows;
  assert.equal(a["NO.NOTA"], b["NO.NOTA"]);
  assert.equal(a["NO. DT"], b["NO. DT"]);
  assert.notEqual(a._sourceRowId, b._sourceRowId);
  assert.ok(approve(group, a));
  assert.equal(getEffectiveValidation(group).unresolvedDatetimeConflictCount, 1);
  assert.equal(store.getDatetimeConflictApproval(store.datetimeConflictKeyFields(getGroupKey(group), b)), null);
});

test("identity: not shared across cleaning groups or uploads", () => {
  fresh();
  const g1 = hyncGroup([CONFLICT], "DS");
  const row = g1.validation.datetimeConflictRows[0];
  approve(g1, row);
  // Same physical row identity placed in a different group (e.g. NS bucket).
  const g2 = buildGroup("HYNC", [{ ...row }], "NS");
  assert.equal(getGroupKey(g1) === getGroupKey(g2), false);
  assert.equal(getEffectiveValidation(g2).unresolvedDatetimeConflictCount, 1);
  // Same group + row, different upload id.
  const g3 = buildGroup("HYNC", [{ ...row, _sourceUploadId: "up-2" }], "DS");
  assert.equal(getEffectiveValidation(g3).unresolvedDatetimeConflictCount, 1);
});

test("identity: a changed timestamp pair or source row invalidates the confirmation", () => {
  fresh();
  const group = hyncGroup([CONFLICT]);
  const row = group.validation.datetimeConflictRows[0];
  approve(group, row);
  const changedEmpty = buildGroup("HYNC", [{ ...row, [EMPTY]: d(2026, 7, 14, 8, 16) }]);
  assert.equal(getEffectiveValidation(changedEmpty).unresolvedDatetimeConflictCount, 1);
  const changedLoaded = buildGroup("HYNC", [{ ...row, [LOADED]: d(2026, 7, 14, 8, 31) }]);
  assert.equal(getEffectiveValidation(changedLoaded).unresolvedDatetimeConflictCount, 1);
  const otherRow = buildGroup("HYNC", [{ ...row, _sourceRowId: "other-row" }]);
  assert.equal(getEffectiveValidation(otherRow).unresolvedDatetimeConflictCount, 1);
});

test("identity: rows without source identity cannot carry a confirmation", () => {
  fresh();
  const group = hyncGroup([CONFLICT]);
  const row = { ...group.validation.datetimeConflictRows[0] };
  delete row._sourceRowId;
  assert.equal(approve(group, row), null);
  const row2 = { ...group.validation.datetimeConflictRows[0], _sourceUploadId: undefined };
  assert.equal(approve(group, row2), null);
});

test("lifecycle: a new cleaning run (Refresh / Clear / re-run) invalidates prior confirmations", () => {
  fresh();
  const group = hyncGroup([CONFLICT]);
  const row = group.validation.datetimeConflictRows[0];
  approve(group, row);
  assert.equal(getGroupReadiness(group).status, READINESS.READY_WITH_INFO);
  const before = store.getRunId();
  store.startNewRun();
  assert.equal(store.getRunId(), before + 1);
  assert.equal(getEffectiveValidation(group).confirmedDatetimeConflictCount, 0);
  assert.equal(getGroupReadiness(group).status, READINESS.ACTION_REQUIRED);
});

test("lifecycle: confirmations persist across result-view switches (re-reads) and are memory-only", () => {
  fresh();
  const group = hyncGroup([CONFLICT]);
  approve(group, group.validation.datetimeConflictRows[0]);
  for (let i = 0; i < 3; i += 1) assert.equal(getEffectiveValidation(group).confirmedDatetimeConflictCount, 1);
  const src = fs.readFileSync(path.join(repoRoot, "js/core/datetime-conflict-store.js"), "utf8");
  const code = src.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  assert.ok(!/localStorage|sessionStorage|indexedDB/.test(code), "no persistent storage");
  const resultPage = fs.readFileSync(path.join(repoRoot, "js/ui/result-page.js"), "utf8");
  const calls = resultPage.match(/startNewDatetimeConflictRun\(\);/g) || [];
  assert.equal(calls.length, 2, "reset() and showGroups() both start a new run");
});

// ------------------------------------------------- Contact Weighbridge ----
test("contact: message uses the real row information and matches the specified format", () => {
  fresh();
  const row = {
    Profile: "HYNC", TANGGAL: "2026-12-17", Shift: "DS", "NO.NOTA": "26000125", "NO. DT": "SCM-LIM 934",
    "PILE ID": "SCHY02814", [LOADED]: d(2026, 12, 17, 8, 30, 0), [EMPTY]: d(2026, 12, 17, 8, 15, 0),
  };
  const expected = [
    "Mohon verifikasi data timbangan berikut:",
    "",
    "Profile: HYNC",
    "Tanggal: 2026-12-17",
    "Shift: DS",
    "NO.NOTA: 26000125",
    "NO. DT: SCM-LIM 934",
    "PILE ID: SCHY02814",
    "",
    "Loaded Datetime: 2026-12-17 08:30:00",
    "Empty Datetime: 2026-12-17 08:15:00",
    "",
    "Waktu timbang isi tercatat lebih akhir daripada waktu timbang kosong.",
    "",
    "Mohon konfirmasi apakah kedua waktu penimbangan tersebut sudah benar.",
    "Terima kasih.",
  ].join("\n");
  assert.equal(buildClarificationMessage(row), expected);
});

test("contact: building/copying the message never resolves the conflict or touches the store", () => {
  fresh();
  const group = hyncGroup([CONFLICT]);
  const row = group.validation.datetimeConflictRows[0];
  const msg = buildClarificationMessage(row);
  assert.ok(msg.includes(row["NO.NOTA"]) && msg.includes(row["NO. DT"]) && msg.includes(row["PILE ID"]));
  assert.ok(msg.includes("2026-07-14 08:30:00") && msg.includes("2026-07-14 08:15:00"));
  assert.equal(getGroupReadiness(group).status, READINESS.ACTION_REQUIRED);
  assert.equal(getEffectiveValidation(group).confirmedDatetimeConflictCount, 0);

  // The Contact dialog only builds + copies: it must not reach the approval API.
  const src = fs.readFileSync(path.join(repoRoot, "js/ui/datetime-conflict-dialog.js"), "utf8");
  const contact = src.slice(src.indexOf("export function openContactWeighbridgeDialog"), src.indexOf("export function closeDatetimeConflictDialog"));
  assert.ok(contact.includes("copyToClipboard") && contact.includes("buildClarificationMessage"));
  assert.ok(!/approveDatetimeConflict|revokeDatetimeConflict/.test(contact));
  assert.ok(!/fetch\(|XMLHttpRequest|whatsapp|mailto:|wa\.me/i.test(src), "nothing is sent automatically");
});

test("contact: copying the clarification message is independent of clean-data copy gating", () => {
  fresh();
  const group = hyncGroup([CONFLICT]);
  const blocked = (g) => getGroupReadiness(g).blocking;
  assert.equal(isCopyScopeBlocked({ groups: [group], fileErrors: [], files: [] }, "HYNC", blocked), true);
  const rp = fs.readFileSync(path.join(repoRoot, "js/ui/result-page.js"), "utf8");
  const dlg = fs.readFileSync(path.join(repoRoot, "js/ui/datetime-conflict-dialog.js"), "utf8");
  assert.ok(!/isCopyScopeBlocked|readiness/.test(dlg), "message copy has no readiness dependency");
  // The only clean-data TSV copy paths remain the two gated action-bar handlers.
  assert.equal((rp.match(/rowsToTsv\(/g) || []).length, 2);
  assert.equal((rp.match(/isCopyScopeBlocked\(currentResult/g) || []).length >= 4, true);
});

// ------------------------------------------------------------------ i18n --
test("i18n: new keys exist in English and Indonesian with the specified wording", () => {
  const { t, setLanguage } = i18n;
  const KEYS = [
    "validation.datetimeConflictTotal", "validation.datetimeConflictUnresolved", "validation.datetimeConflictConfirmed",
    "datetimeConflict.warningLine1", "datetimeConflict.warningLine2", "datetimeConflict.confirmOriginal", "datetimeConflict.contact",
    "datetimeConflict.copyMessage", "blockingSummary.datetimeConflict", "profile.datetimeConflictHeading",
  ];
  setLanguage("en");
  assert.equal(t("datetimeConflict.warningLine1"), "Loaded Datetime is later than Empty Datetime.");
  assert.equal(t("datetimeConflict.warningLine2"), "Please verify the original weighing timestamps.");
  assert.equal(t("datetimeConflict.confirmOriginal"), "Confirm Original Data");
  assert.equal(t("datetimeConflict.contact"), "Contact Weighbridge");
  for (const k of KEYS) assert.notEqual(t(k, { count: 1 }), k, `en missing ${k}`);
  setLanguage("id");
  assert.equal(t("datetimeConflict.warningLine1"), "Waktu timbang isi tercatat lebih akhir daripada waktu timbang kosong.");
  assert.equal(t("datetimeConflict.warningLine2"), "Mohon verifikasi waktu penimbangan pada data sumber.");
  assert.equal(t("datetimeConflict.confirmOriginal"), "Konfirmasi Data Asli");
  assert.equal(t("datetimeConflict.contact"), "Hubungi Timbangan");
  for (const k of KEYS) assert.notEqual(t(k, { count: 1 }), k, `id missing ${k}`);
  setLanguage("en");
});

test("i18n: every datetime/dialog key used by the new UI exists in both languages", () => {
  const src = fs.readFileSync(path.join(repoRoot, "js/ui/i18n.js"), "utf8");
  const used = new Set();
  for (const f of ["js/ui/datetime-conflict-dialog.js", "js/ui/profile-page.js", "js/ui/validation-panel.js", "js/ui/group-status-presentation.js"]) {
    const text = fs.readFileSync(path.join(repoRoot, f), "utf8");
    for (const m of text.matchAll(/\bt\("((?:datetimeConflict|profile\.datetime|validation\.datetime|blockingSummary\.datetime)[^"]*)"/g)) used.add(m[1]);
  }
  assert.ok(used.size >= 20);
  for (const key of used) {
    const count = src.split(`"${key}":`).length - 1;
    assert.equal(count, 2, `${key} must be defined once per language`);
  }
});

// ---------------------------------------------- app-shell / SW allowlist --
test("service worker: every new module is in the precached app shell", () => {
  const sw = fs.readFileSync(path.join(repoRoot, "service-worker.js"), "utf8");
  for (const f of ["js/core/weighing-datetime.js", "js/core/datetime-conflict-store.js", "js/ui/datetime-conflict-dialog.js"]) {
    assert.ok(sw.includes(`"./${f}"`), `${f} missing from APP_SHELL_URLS`);
    assert.ok(fs.existsSync(path.join(repoRoot, f)));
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
