import {
  findHeaderRowIndex,
  buildHeaderMap,
  rowContainsMarker,
} from "../../core/schema-detector.js";
import {
  getSourceTimestamp,
  getSourceOwnDateTime,
  getReportDate,
  toDateKey,
} from "../../core/datetime-utils.js";
import { sourceRowId as getSourceRowId, hasTicket } from "../../core/source-ledger.js";
import { cleanNet } from "../../core/reconciliation-weight.js";
import {
  cleanPileId,
  canonicalizeHyncPileId,
  parseSourceGrade,
  deriveType,
  deriveBuyerHyncSlnc,
  normalizeDumpingLocation,
} from "../../core/normalizers.js";
import { validateWeightIntegrity } from "../../core/weight-integrity.js";
import { validateMinimumNetWeight } from "../../core/net-weight-validation.js";

const REQUIRED_HEADERS = [
  "流水号",
  "车号",
  "毛重",
  "皮重",
  "净重",
  "毛重时间",
  "备注",
];
const MARKER = "SCHY";
const MARKER_HEADER_CANDIDATES = ["备注", "PILE ID"];
const SERIAL_HEADER = "流水号";
const DT_ID_HEADER = "车号";
const GROSS_HEADER = "毛重";
const TARE_HEADER = "皮重";
const NET_HEADER = "净重";
const DATE_HEADER = "日期";
const TIMESTAMP_HEADER = "毛重时间";
const EMPTY_TIMESTAMP_HEADER = "皮重时间";
const SPEC_HEADER = "规格";
// Optional source column (收货单位): never part of REQUIRED_HEADERS.
const DUMPING_LOCATION_HEADER = "收货单位";
const PROFILE_ID = "HYNC";

export function clean(workbook, { joinContractor, listDt, weightIntegrityConfig, minimumNetWeightConfig, uploadId }) {
  const cleanRows = [];
  const lostRows = [];
  const skippedRows = [];

  // Only the first worksheet is treated as detail data. HYNC/SLNC workbooks
  // carry later "汇总表" / "1 HARI" summary sheets that must never be parsed
  // as raw rows (v0.2.0-prepilot revision 3).
  const sheet = workbook.sheets[0];
  if (!sheet) return null;

  const headerIndex = findHeaderRowIndex(sheet.rows, REQUIRED_HEADERS);
  if (headerIndex === -1) return null;

  const headerMap = buildHeaderMap(sheet.rows[headerIndex]);
  const markerHeader = MARKER_HEADER_CANDIDATES.find(
    (header) => headerMap[header] !== undefined
  );
  const markerColumn = markerHeader !== undefined ? headerMap[markerHeader] : -1;
  const timestampColumn = headerMap[TIMESTAMP_HEADER];
  const emptyTimestampColumn = headerMap[EMPTY_TIMESTAMP_HEADER];
  const dateColumn = headerMap[DATE_HEADER];
  const serialColumn = headerMap[SERIAL_HEADER];
  const dtIdColumn = headerMap[DT_ID_HEADER];
  const grossColumn = headerMap[GROSS_HEADER];
  const tareColumn = headerMap[TARE_HEADER];
  const netColumn = headerMap[NET_HEADER];
  const specColumn = headerMap[SPEC_HEADER];
  const dumpingLocationColumn = headerMap[DUMPING_LOCATION_HEADER];

  if (markerColumn === -1 || timestampColumn === undefined) return null;

  const dataRows = sheet.rows.slice(headerIndex + 1);
  const hasMarker = dataRows.some((row) => rowContainsMarker(row, markerColumn, MARKER));
  if (!hasMarker) return null;

  dataRows.forEach((row, index) => {
    const rowIndex = headerIndex + index + 1;
    const excelRowNumber = (sheet.firstExcelRow ?? 1) + rowIndex;
    const sourceRowId = getSourceRowId(sheet, rowIndex);

    // A worksheet's used range can extend past its last real data row
    // (formatting/merged cells reaching far below row 440, for example) —
    // sheet_to_json still yields one row per index in that range. Those
    // rows carry no data at all and are not detail-row candidates; scoring
    // them against timestamp/ticket-id validity would misreport them as
    // excluded rows even though they were never real source data.
    if (row.every((cell) => String(cell ?? "").trim() === "")) {
      skippedRows.push({ sourceRowId, rowIndex: excelRowNumber, reason: "blank-row" });
      return;
    }

    const timestamp = getSourceTimestamp(
      dateColumn !== undefined ? row[dateColumn] : undefined,
      row[timestampColumn]
    );
    // Pass-through source datetime of the empty (tare) weighing. Display data
    // only: a missing or invalid value stays blank and never affects eligibility.
    const emptyTimestamp =
      emptyTimestampColumn !== undefined ? getSourceOwnDateTime(row[emptyTimestampColumn]) : null;
    const serial = serialColumn !== undefined ? row[serialColumn] : undefined;
    const hasTicketId = hasTicket(serial);

    if (!timestamp || !hasTicketId) {
      lostRows.push({
        sourceRowId,
        rowIndex: excelRowNumber,
        reason: !timestamp ? "invalid-datetime" : "missing-ticket-id",
      });
      return;
    }

    // Operational report date comes from 日期 (report date), never from
    // 毛重时间's own date — a Night Shift file's row timestamps can cross
    // midnight, but the report as a whole must stay one operational group
    // (v0.2.0-prepilot revision 3). Falls back to the row timestamp only if
    // 日期 itself is unparseable, so a malformed date column can't turn an
    // otherwise-valid row into a lost row.
    const reportDateRaw = dateColumn !== undefined ? row[dateColumn] : undefined;
    const reportDate = getReportDate(reportDateRaw, timestamp);

    const remark = markerColumn !== -1 ? row[markerColumn] : "";
    // HYNC-only hyphen canonicalization (v1.0.1-predeploy) — see
    // canonicalizeHyncPileId in normalizers.js. SLNC/ESG deliberately do
    // not call this.
    const pileId = canonicalizeHyncPileId(cleanPileId(remark));
    const dtIdRaw = dtIdColumn !== undefined ? row[dtIdColumn] : "";
    const netRaw = row[netColumn];
    const spec = specColumn !== undefined ? row[specColumn] : "";
    const { source, grade } = parseSourceGrade(spec);
    const { contractor, normalizedDtId } = joinContractor(dtIdRaw, listDt);

    // Row-level weight integrity (v1.1.0, DECISIONS.md D010): validated
    // against the raw source cells at source precision, before any /1000
    // tonnage conversion — never against the converted Net value below.
    // The result is validation metadata only; Recorded Net (netRaw/Net)
    // continues unmodified regardless of the outcome.
    const weightIntegrity = validateWeightIntegrity({
      gross: grossColumn !== undefined ? row[grossColumn] : undefined,
      tare: tareColumn !== undefined ? row[tareColumn] : undefined,
      recordedNet: netColumn !== undefined ? row[netColumn] : undefined,
      profile: PROFILE_ID,
      config: weightIntegrityConfig,
      sourceRowId,
    });

    // Low Net Weight Confirmation (v1.3.0): reuses the weight-integrity
    // result's already-parsed recordedNetMinorUnits — never a second
    // parse of the raw 净重 cell. Validation metadata only; Net (netRaw)
    // continues unmodified regardless of the outcome.
    const lowNetWeight = validateMinimumNetWeight({
      weightIntegrity,
      profile: PROFILE_ID,
      config: minimumNetWeightConfig,
      sourceRowId,
    });

    cleanRows.push({
      TANGGAL: toDateKey(reportDate),
      "NO. DT": normalizedDtId,
      Contractor: contractor,
      Shift: null,
      Datetime: timestamp,
      "NO.NOTA": String(serial).trim(),
      Type: deriveType(pileId),
      Buyer: deriveBuyerHyncSlnc(pileId),
      Net: cleanNet(netRaw, PROFILE_ID),
      "PILE ID": pileId,
      Source: source,
      Grade: grade,
      "Loaded Datetime": timestamp,
      "Empty Datetime": emptyTimestamp,
      "Dumping Location": normalizeDumpingLocation(
        dumpingLocationColumn !== undefined ? row[dumpingLocationColumn] : "",
        PROFILE_ID
      ),
      Profile: PROFILE_ID,
      _timestamp: timestamp,
      _rawDtId: dtIdRaw,
      _sourceRowId: sourceRowId,
      _sourceUploadId: uploadId,
      _weightIntegrity: weightIntegrity,
      _lowNetWeight: lowNetWeight,
    });
  });

  return { cleanRows, lostRows, skippedRows };
}
