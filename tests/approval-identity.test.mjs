import assert from "node:assert/strict";
import test from "node:test";
import { installPipelineEnvironment } from "./helpers/pipeline-harness.mjs";
import { runCleaning } from "../js/core/cleaning-orchestrator.js";
import { getGroupKey } from "../js/core/group-key.js";
import { isCopyScopeBlocked } from "../js/core/readiness.js";
import * as weight from "../js/core/weight-exception-store.js";
import * as lowNet from "../js/core/low-net-weight-store.js";
import { getEffectiveValidation, getGroupReadiness } from "../js/ui/group-readiness.js";

installPipelineEnvironment();

const headers = ["NO.NOTA", "NO. DT", "TIMBANGAN ISI", "TIMBANGAN KOSONG", "TIMBANGAN BERSIH",
  "JAM TIMBANG ISI", "TANGGAL", "PILE ID", "KODE ORE"];
const date = "2026-05-16";

function upload(fileName, ticket, { net, gross }, { lostRow = false } = {}) {
  const row = [ticket, "SCM-LIM 355 DT", gross, 24.50, net, date + " 09:00:00", date,
    "SCESG-EX-000119", "L31-07 (NI:1.20)"];
  const rows = [headers, row];
  if (lostRow) rows.push(["lost", ...row.slice(1, 5), "bad clock", ...row.slice(6)]);
  const book = XLSX.utils.book_new();
  const sheet = XLSX.utils.sheet_add_aoa({}, rows, { origin: "B4" });
  const range = XLSX.utils.decode_range(sheet["!ref"]);
  range.s = XLSX.utils.decode_cell("B4");
  sheet["!ref"] = XLSX.utils.encode_range(range);
  XLSX.utils.book_append_sheet(book, sheet, "Detail");
  const buffer = XLSX.write(book, { type: "buffer", bookType: "xlsx" });
  return { file: new File([buffer], fileName), bucket: "DS" };
}

const mechanisms = [
  {
    name: "weight exception",
    weights: { gross: 73.26, net: 42 },
    evidence: "_weightIntegrity",
    approvedCount: "approvedWeightExceptionCount",
    unresolvedCount: "unresolvedWeightMismatchCount",
    approve: weight.approveException, revoke: weight.revokeException, get: weight.getApproval,
    forGroup: weight.getApprovalsForGroup, reset: weight.startNewRun,
  },
  {
    name: "low-Net confirmation",
    weights: { gross: 42.50, net: 18 },
    evidence: "_lowNetWeight",
    approvedCount: "approvedLowNetExceptionCount",
    unresolvedCount: "unresolvedLowNetCount",
    approve: lowNet.approveLowNetException, revoke: lowNet.revokeLowNetException, get: lowNet.getLowNetApproval,
    forGroup: lowNet.getLowNetApprovalsForGroup, reset: lowNet.startNewRun,
  },
];

function record(group, row, evidence) {
  return {
    groupId: getGroupKey(group),
    sourceUploadId: row._sourceUploadId,
    sourceFilename: row._sourceFilename,
    ...row[evidence],
    confirmedBy: "Builder",
    confirmationReference: row["NO.NOTA"],
  };
}

function copyBlocked(result) {
  return isCopyScopeBlocked(result, "ESG", (group) => getGroupReadiness(group).blocking);
}

for (const mechanism of mechanisms) {
  for (const sameFilename of [false, true]) {
    test(`${mechanism.name} isolates uploads with ${sameFilename ? "identical" : "different"} filenames`, async () => {
      mechanism.reset();
      const result = await runCleaning([
        upload("A.xlsx", "ticket-A", mechanism.weights),
        upload(sameFilename ? "A.xlsx" : "B.xlsx", "ticket-B", mechanism.weights),
      ]);
      assert.equal(result.groups.length, 1);
      const [group] = result.groups;
      const [first, second] = group.rows.map((row) => record(group, row, mechanism.evidence));
      assert.equal(first.sourceRowId, "Detail#R5");
      assert.equal(first.sourceRowId, second.sourceRowId);
      assert.notEqual(first.sourceUploadId, second.sourceUploadId);
      assert.equal(first.recordedNetMinorUnits, second.recordedNetMinorUnits);
      assert.equal(group.reconciliation.status, "RECONCILED");
      assert.equal(copyBlocked(result), true);

      const firstKey = mechanism.approve(first);
      const effective = getEffectiveValidation(group);
      assert.deepEqual({
        approved: effective[mechanism.approvedCount],
        unresolved: effective[mechanism.unresolvedCount],
        approvalForB: mechanism.get(second)?.confirmationReference ?? null,
        copyBlocked: copyBlocked(result),
      }, { approved: 1, unresolved: 1, approvalForB: null, copyBlocked: true });

      const secondKey = mechanism.approve(second);
      assert.notEqual(firstKey, secondKey);
      assert.deepEqual(mechanism.forGroup(first.groupId).map(({ confirmationReference }) => confirmationReference),
        ["ticket-A", "ticket-B"]);
      assert.equal(copyBlocked(result), false);

      mechanism.revoke(first);
      assert.equal(mechanism.get(first), null);
      assert.equal(mechanism.get(second).confirmationReference, "ticket-B");
      assert.equal(getEffectiveValidation(group)[mechanism.unresolvedCount], 1);
      assert.equal(copyBlocked(result), true);
    });
  }

  test(`${mechanism.name} retains run, group, coordinates and source-weight identity`, async () => {
    mechanism.reset();
    const { groups: [group] } = await runCleaning([upload("A.xlsx", "ticket-A", mechanism.weights)]);
    const approved = record(group, group.rows[0], mechanism.evidence);
    const key = mechanism.approve(approved);
    const missingUpload = { ...approved, sourceUploadId: undefined };
    assert.equal(mechanism.approve(missingUpload), null);
    assert.equal(mechanism.get(missingUpload), null);
    mechanism.revoke(missingUpload);
    assert.ok(mechanism.get(approved));
    for (const change of [
      { groupId: "ESG|2026-05-17|DS" },
      { sourceRowId: "Other#R5" },
      { sourceRowId: "Detail#R6" },
      { recordedNetMinorUnits: approved.recordedNetMinorUnits + 1 },
      ...(mechanism.evidence === "_weightIntegrity" ? [
        { grossMinorUnits: approved.grossMinorUnits + 1 },
        { tareMinorUnits: approved.tareMinorUnits + 1 },
      ] : []),
    ]) {
      assert.equal(mechanism.get({ ...approved, ...change }), null);
    }
    mechanism.reset();
    assert.equal(mechanism.get(approved), null);
    assert.equal(getEffectiveValidation(group)[mechanism.unresolvedCount], 1);
    assert.notEqual(mechanism.approve(approved), key);
  });

  test(`${mechanism.name} leaves reconciliation blockers in force`, async () => {
    mechanism.reset();
    const result = await runCleaning([upload("A.xlsx", "ticket-A", mechanism.weights, { lostRow: true })]);
    const [group] = result.groups;
    mechanism.approve(record(group, group.rows[0], mechanism.evidence));
    assert.equal(getEffectiveValidation(group)[mechanism.unresolvedCount], 0);
    assert.equal(group.reconciliation.issues[0].code, "LOST_HAULING_ROW");
    assert.equal(copyBlocked(result), true);
  });
}
