import { buildHeaderMap, rowContainsMarker } from "./schema-detector.js";
import { getSourceTimestamp, getReportDate, toDateKey } from "./datetime-utils.js";
import { parseWeight } from "./reconciliation-weight.js";

export const ROW_CATEGORY = Object.freeze({
  VALID: "VALID_HAULING_ROW",
  INVALID: "INVALID_HAULING_ROW",
  HEADER: "REPORT_HEADER",
  SUBTOTAL: "REPORT_SUBTOTAL",
  METADATA: "METADATA_ROW",
  BLANK: "BLANK_ROW",
  UNKNOWN: "UNCLASSIFIED_ROW",
});

const chinese = {
  headers: ["流水号", "车号", "毛重", "皮重", "净重", "毛重时间", "备注"],
  ticket: "流水号", truck: "车号", weights: ["毛重", "皮重", "净重"],
  timestamp: "毛重时间", date: "日期", context: ["皮重时间", "备注", "规格"],
};
const esg = {
  headers: ["TIMBANGAN ISI", "TIMBANGAN KOSONG", "TIMBANGAN BERSIH"],
  ticket: "NO.NOTA", truck: "NO. DT",
  weights: ["TIMBANGAN ISI", "TIMBANGAN KOSONG", "TIMBANGAN BERSIH"],
  timestamp: "JAM TIMBANG ISI", date: "TANGGAL",
  context: ["JAM TIMBANG KOSONG", "PILE ID", "KODE ORE", "MATERIAL"],
};
const layouts = { HYNC: chinese, SLNC: chinese, ESG: esg };
const markers = { HYNC: "SCHY", SLNC: "SCSL" };
const metadataLabel = /^(?:NAMA MATERIAL|PENYUPLAI|PENERIMA|PILE ID|KODE ORE|BERAT TOTAL|JUMLAH UNIT)\s*[:：]/i;

export function sourceRowId(sheet, index) {
  return `${sheet.name}#R${(sheet.firstExcelRow ?? 1) + index}`;
}

function present(value) {
  return value != null && String(value).trim() !== "";
}

export function hasTicket(value) {
  return (typeof value === "string" && present(value)) || Number.isFinite(value);
}

function inspectHeader(row, layout, profile) {
  const cells = row.map((cell) => String(cell ?? "").trim());
  const values = profile === "ESG" ? cells.map((cell) => cell.toUpperCase()) : cells;
  const known = [layout.ticket, layout.truck, layout.timestamp, layout.date, ...layout.weights];
  const matching = known.filter((key) => values.includes(key));
  const full = layout.headers.every((key) => values.includes(key));
  // Multiple distinct column captions identify a broken table boundary.
  const partial = matching.length >= 3 && matching.some((key) => layout.weights.includes(key));
  if (!full && !partial) return null;
  const map = buildHeaderMap(values);
  const complete = full && [layout.ticket, layout.timestamp, ...layout.weights].every(
    (key) => values.filter((value) => value === key).length === 1
  );
  const conflictsWithDetail = row.some((cell) => cell instanceof Date || typeof cell === "number");
  return { map, complete, conflictsWithDetail };
}

export function detectLedgerProfile(sheet) {
  if (!sheet) return null;
  const chineseHeaders = sheet.rows.findIndex((row) => inspectHeader(row, chinese, "HYNC"));
  if (chineseHeaders >= 0) {
    const map = buildHeaderMap(sheet.rows[chineseHeaders]);
    const markerColumn = map["备注"] ?? map["PILE ID"];
    for (const profile of ["HYNC", "SLNC"]) {
      if (sheet.rows.slice(chineseHeaders + 1).some((row) =>
        rowContainsMarker(row, markerColumn, markers[profile])
      )) return profile;
    }
  }
  return sheet.rows.some((row) => inspectHeader(row, esg, "ESG")) ? "ESG" : null;
}

export function buildSourceLedger(sheet, profile, uploadId, fileName) {
  const layout = layouts[profile];
  const headers = sheet.rows.map((row) => inspectHeader(row, layout, profile));
  const firstHeader = headers.find(Boolean);
  const fallbackMap = headers.find((header) => header?.complete)?.map ?? firstHeader?.map ?? {};
  const coverageIssues = [];
  let activeHeader;
  let inEsgFooter = false;
  const entries = sheet.rows.map((cells, index) => {
    const header = headers[index];
    if (header && !header.conflictsWithDetail) {
      activeHeader = header;
      inEsgFooter = false;
    }
    const map = activeHeader?.map ?? fallbackMap;
    const ticket = cells[map[layout.ticket]];
    const truck = cells[map[layout.truck]];
    const [gross, tare, net] = layout.weights.map((key) => cells[map[key]]);
    const timestampRaw = cells[map[layout.timestamp]];
    const dateRaw = cells[map[layout.date]];
    const timestamp = getSourceTimestamp(dateRaw, timestampRaw);
    const date = getReportDate(dateRaw, timestamp);
    const netUnits = parseWeight(net, profile === "ESG" ? 2 : 0);
    const entry = {
      uploadId, fileName, worksheet: sheet.name,
      excelRow: (sheet.firstExcelRow ?? 1) + index,
      sourceRowId: sourceRowId(sheet, index),
      cells, ticket, truck, gross, tare, net, netUnits, timestampRaw, dateRaw,
      dateKey: date ? toDateKey(date) : null,
    };
    const tagged = (category, ...reasons) => ({ ...entry, category, reasons });
    const columns = cells.flatMap((value, column) => present(value) ? [column] : []);

    if (!columns.length) return tagged(ROW_CATEGORY.BLANK, "empty-source-cells");
    if (header) {
      if (header.conflictsWithDetail) {
        coverageIssues.push({ code: "INCOMPLETE_SOURCE_COVERAGE", source: entry, dateKey: null });
        return tagged(ROW_CATEGORY.UNKNOWN, "conflicting-header-and-hauling-evidence");
      }
      if (!header.complete) {
        coverageIssues.push({ code: "INCOMPLETE_SOURCE_COVERAGE", source: entry, dateKey: null });
        return tagged(ROW_CATEGORY.UNKNOWN, "incomplete-or-ambiguous-detail-header");
      }
      return tagged(ROW_CATEGORY.HEADER, "detail-column-captions");
    }

    if (profile === "ESG") {
      const ticketColumn = map[layout.ticket];
      const truckColumn = map[layout.truck];
      const label = String(ticket ?? "").trim();
      const title = /^DATA TIMBANGAN [O0]RE\b/i.test(label);
      const subtotal = label.toUpperCase() === "TOTAL";
      const metadata = metadataLabel.test(label);
      const summaryColumns = [map.NO, ticketColumn, ...layout.weights.map((key) => map[key])];
      if (title && headers[index + 1] && columns.every((column) => column === ticketColumn)) {
        return tagged(ROW_CATEGORY.HEADER, "esg-title-above-detail-header");
      }
      if (subtotal && activeHeader?.complete && !inEsgFooter &&
          [gross, tare, net].every((weight) => parseWeight(weight, 2) !== null) &&
          columns.every((column) => summaryColumns.includes(column))) {
        inEsgFooter = true;
        return tagged(ROW_CATEGORY.SUBTOTAL, "esg-total-in-block-weight-columns");
      }
      const hasSummaryValue = /^(?:BERAT TOTAL|JUMLAH UNIT)\s*[:：]/i.test(label);
      if (metadata && inEsgFooter && columns.every((column) =>
        column === ticketColumn ||
        (hasSummaryValue && column === truckColumn && parseWeight(cells[column], 2) !== null)
      )) {
        return tagged(ROW_CATEGORY.METADATA, "esg-labelled-block-footer");
      }
      if (title || subtotal || metadata) {
        return tagged(ROW_CATEGORY.UNKNOWN, "conflicting-or-out-of-context-esg-report-label");
      }
    }

    if (!activeHeader) return tagged(ROW_CATEGORY.UNKNOWN, "no-preceding-detail-header");

    // A combination of independent signals identifies hauling candidates
    // even if the cleaner cannot emit them. Ticket syntax is unrestricted.
    const hasWeight = [gross, tare, net].some(present);
    const hasContext = layout.context.some((key) => present(cells[map[key]]));
    const hasIdentity = hasTicket(ticket) || hasTicket(truck);
    const hasTime = present(timestampRaw);
    const hauling = (hasIdentity && (hasWeight || hasTime || hasContext)) ||
      (hasWeight && (hasTime || hasContext));
    if (!hauling || inEsgFooter) {
      return tagged(ROW_CATEGORY.UNKNOWN, "insufficient-or-conflicting-hauling-evidence");
    }
    const reasons = [];
    if (!activeHeader.complete) reasons.push("incomplete-detail-header");
    if (!hasTicket(ticket)) reasons.push("missing-or-invalid-ticket");
    if (!timestamp) reasons.push("invalid-datetime");
    if (netUnits === null) reasons.push("unquantifiable-recorded-net");
    if (netUnits < 0n) reasons.push("negative-recorded-net");
    return reasons.length
      ? tagged(ROW_CATEGORY.INVALID, ...reasons)
      : tagged(ROW_CATEGORY.VALID, "hauling-evidence");
  });
  return { profile, uploadId, fileName, entries, coverageIssues };
}
