// Weighing Datetime Conflict dialogs (v2.0.0): "Confirm Original Data" and
// "Contact Weighbridge". Mirrors js/ui/low-net-weight-dialog.js's structure
// and reuses its dialog/field styling. Row-scoped only — there is
// deliberately no bulk confirmation or "Approve All" anywhere in this module
// or its callers.
import {
  approveDatetimeConflict,
  datetimeConflictKeyFields,
} from "../core/datetime-conflict-store.js";
import { buildClarificationMessage } from "../core/weighing-datetime.js";
import { formatFullDatetime } from "../core/output-formatter.js";
import { copyToClipboard } from "./clipboard-utils.js";
import { t } from "./i18n.js";

let dialogEl = null;
let lastTrigger = null;

function ensureDialog() {
  if (dialogEl) return dialogEl;
  dialogEl = document.createElement("dialog");
  dialogEl.className = "secondary-dialog weight-exception-modal";
  dialogEl.setAttribute("aria-labelledby", "datetime-conflict-dialog-title");
  document.body.appendChild(dialogEl);
  dialogEl.addEventListener("close", () => {
    if (lastTrigger) lastTrigger.focus();
  });
  return dialogEl;
}

function addDetailRow(container, label, value) {
  const row = document.createElement("div");
  row.className = "weight-exception-detail-row";
  const labelEl = document.createElement("span");
  labelEl.className = "weight-exception-detail-label";
  labelEl.textContent = label;
  const valueEl = document.createElement("span");
  valueEl.className = "weight-exception-detail-value";
  valueEl.textContent = value;
  row.appendChild(labelEl);
  row.appendChild(valueEl);
  container.appendChild(row);
}

function buildTextField(labelText, { required = false, multiline = false } = {}) {
  const wrap = document.createElement("div");
  wrap.className = "weight-exception-field";

  const label = document.createElement("label");
  label.className = "weight-exception-field-label";
  label.textContent = required ? `${labelText} *` : labelText;

  const input = multiline ? document.createElement("textarea") : document.createElement("input");
  if (!multiline) input.type = "text";
  input.className = "weight-exception-field-input";
  const inputId = `datetime-conflict-field-${Math.random().toString(36).slice(2)}`;
  input.id = inputId;
  label.htmlFor = inputId;

  wrap.appendChild(label);
  wrap.appendChild(input);
  return { wrap, input };
}

function addRowIdentity(detail, row) {
  addDetailRow(detail, t("profile.datetimeProfileColumn"), String(row.Profile ?? ""));
  addDetailRow(detail, t("profile.datetimeReportDateColumn"), String(row.TANGGAL ?? ""));
  addDetailRow(detail, t("profile.datetimeShiftColumn"), String(row.Shift ?? ""));
  addDetailRow(detail, "NO.NOTA", String(row["NO.NOTA"] ?? ""));
  addDetailRow(detail, "NO. DT", String(row["NO. DT"] ?? ""));
  addDetailRow(detail, "PILE ID", String(row["PILE ID"] ?? ""));
  addDetailRow(detail, t("profile.datetimeLoadedColumn"), formatFullDatetime(row["Loaded Datetime"]));
  addDetailRow(detail, t("profile.datetimeEmptyColumn"), formatFullDatetime(row["Empty Datetime"]));
}

function startDialog(titleText, triggerButton) {
  lastTrigger = triggerButton || null;
  const dialog = ensureDialog();
  dialog.innerHTML = "";

  const header = document.createElement("div");
  header.className = "weight-exception-header";
  const title = document.createElement("h3");
  title.id = "datetime-conflict-dialog-title";
  title.textContent = titleText;
  header.appendChild(title);
  dialog.appendChild(header);
  return dialog;
}

// onResolved(): called after a successful confirmation so the caller
// (profile-page.js) can re-render the panel and refresh copy gating.
export function openDatetimeConfirmDialog({ row, groupId }, onResolved, triggerButton) {
  const dialog = startDialog(t("datetimeConflict.confirmOriginal"), triggerButton);

  const intro = document.createElement("p");
  intro.className = "placeholder-text";
  intro.textContent = t("datetimeConflict.confirmIntro");
  dialog.appendChild(intro);

  const detail = document.createElement("div");
  detail.className = "weight-exception-detail";
  addRowIdentity(detail, row);
  dialog.appendChild(detail);

  const { wrap: confirmedByWrap, input: confirmedByInput } = buildTextField(
    t("weightException.confirmedBy")
  );
  const { wrap: referenceWrap, input: referenceInput } = buildTextField(
    t("weightException.confirmationReference"),
    { required: true }
  );
  const { wrap: notesWrap, input: notesInput } = buildTextField(t("weightException.notes"), {
    multiline: true,
  });
  dialog.appendChild(confirmedByWrap);
  dialog.appendChild(referenceWrap);
  dialog.appendChild(notesWrap);

  const disclaimer = document.createElement("p");
  disclaimer.className = "weight-exception-disclaimer";
  disclaimer.textContent = t("datetimeConflict.disclaimer");
  dialog.appendChild(disclaimer);

  const errorEl = document.createElement("p");
  errorEl.className = "weight-exception-disclaimer";
  errorEl.setAttribute("role", "alert");
  errorEl.hidden = true;
  dialog.appendChild(errorEl);

  const footer = document.createElement("div");
  footer.className = "weight-exception-footer";

  const cancelBtn = document.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.className = "btn-secondary";
  cancelBtn.textContent = t("common.cancel");
  cancelBtn.addEventListener("click", () => dialog.close());
  footer.appendChild(cancelBtn);

  const confirmBtn = document.createElement("button");
  confirmBtn.type = "button";
  confirmBtn.className = "btn-primary";
  confirmBtn.textContent = t("weightException.confirmAction");
  confirmBtn.disabled = true;
  footer.appendChild(confirmBtn);
  dialog.appendChild(footer);

  function updateConfirmButton() {
    confirmBtn.disabled =
      referenceInput.value.trim() === "";
    if (!confirmBtn.disabled) errorEl.hidden = true;
  }
  referenceInput.addEventListener("input", updateConfirmButton);

  confirmBtn.addEventListener("click", () => {
    const key = approveDatetimeConflict({
      ...datetimeConflictKeyFields(groupId, row),
      sourceFilename: row._sourceFilename || "",
      profile: row.Profile,
      confirmedBy: confirmedByInput.value,
      confirmationReference: referenceInput.value,
      notes: notesInput.value.trim(),
      confirmedAt: new Date().toISOString(),
    });
    if (key === null) {
      // Empty reason (guarded above too) or a row without source identity.
      errorEl.textContent =
        referenceInput.value.trim()
          ? t("datetimeConflict.noIdentity")
          : t("datetimeConflict.reasonRequired");
      errorEl.hidden = false;
      return;
    }
    dialog.close();
    if (onResolved) onResolved();
  });

  dialog.showModal();
}

// Prepares the clarification message from the actual conflicting row and
// offers a copy action (existing clipboard utility). Nothing is sent, and
// neither opening this dialog nor copying the message resolves the conflict.
export function openContactWeighbridgeDialog({ row }, triggerButton) {
  const dialog = startDialog(t("datetimeConflict.contactTitle"), triggerButton);

  const intro = document.createElement("p");
  intro.className = "placeholder-text";
  intro.textContent = t("datetimeConflict.contactIntro");
  dialog.appendChild(intro);

  const { wrap, input } = buildTextField(t("datetimeConflict.messageLabel"), { multiline: true });
  input.value = buildClarificationMessage(row);
  input.readOnly = true;
  input.rows = 14;
  dialog.appendChild(wrap);

  const footer = document.createElement("div");
  footer.className = "weight-exception-footer";

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "btn-secondary";
  closeBtn.textContent = t("common.close");
  closeBtn.addEventListener("click", () => dialog.close());
  footer.appendChild(closeBtn);

  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.className = "btn-primary";
  copyBtn.textContent = t("datetimeConflict.copyMessage");
  copyBtn.addEventListener("click", () => copyToClipboard(input.value, copyBtn));
  footer.appendChild(copyBtn);
  dialog.appendChild(footer);

  dialog.showModal();
}

export function closeDatetimeConflictDialog() {
  if (dialogEl && dialogEl.open) dialogEl.close();
}
