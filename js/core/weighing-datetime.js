// Weighing Datetime Integrity (v2.0.0). Pure, DOM-free comparison of a clean
// row's existing parsed "Loaded Datetime" and "Empty Datetime" values.
//
// Display/exception data only: nothing here edits, swaps, completes, or
// converts a timestamp, and nothing here changes row eligibility. Complete
// datetime values (calendar date included) are compared as parsed Date
// instants — never formatted strings — so a midnight crossing compares
// correctly. No timezone conversion is performed.

import { formatFullDatetime } from "./output-formatter.js";

export const DATETIME_PAIR_STATUS = {
  VALID: "VALID",
  CONFLICT: "CONFLICT",
  NOT_VERIFIABLE: "NOT_VERIFIABLE",
};

export const DATETIME_CONFLICT_CODE = "WEIGHING_DATETIME_CONFLICT";

function isValidDate(value) {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

// Loaded <= Empty -> VALID; Loaded > Empty -> CONFLICT; either side missing
// or invalid -> NOT_VERIFIABLE (never counted as a valid comparison).
export function compareWeighingDatetimes(loaded, empty) {
  if (!isValidDate(loaded) || !isValidDate(empty)) return DATETIME_PAIR_STATUS.NOT_VERIFIABLE;
  return loaded.getTime() > empty.getTime()
    ? DATETIME_PAIR_STATUS.CONFLICT
    : DATETIME_PAIR_STATUS.VALID;
}

export function classifyWeighingDatetimeRow(row) {
  return compareWeighingDatetimes(row["Loaded Datetime"], row["Empty Datetime"]);
}

// Clarification message for the weighbridge team. It is an outbound business
// message to Indonesian-speaking weighbridge staff, so its wording is fixed
// (not tied to the operator's UI language) and is built from the actual
// conflicting row only. Composing/copying it never resolves a conflict.
export function buildClarificationMessage(row) {
  return [
    "Mohon verifikasi data timbangan berikut:",
    "",
    `Profile: ${row.Profile ?? ""}`,
    `Tanggal: ${row.TANGGAL ?? ""}`,
    `Shift: ${row.Shift ?? ""}`,
    `NO.NOTA: ${row["NO.NOTA"] ?? ""}`,
    `NO. DT: ${row["NO. DT"] ?? ""}`,
    `PILE ID: ${row["PILE ID"] ?? ""}`,
    "",
    `Loaded Datetime: ${formatFullDatetime(row["Loaded Datetime"])}`,
    `Empty Datetime: ${formatFullDatetime(row["Empty Datetime"])}`,
    "",
    "Waktu timbang isi tercatat lebih akhir daripada waktu timbang kosong.",
    "",
    "Mohon konfirmasi apakah kedua waktu penimbangan tersebut sudah benar.",
    "Terima kasih.",
  ].join("\n");
}
