// Settings → "Application Update" section (v1.3.2) plus its confirmation
// dialog and the page-level "updated in another window" notice.
//
// Presentation only: every decision lives in js/core/app-update.js. The
// Settings dialog rebuilds its content on every language change
// (settings-panel.js), so this module keeps NO state in the DOM — it holds
// one controller subscription for the app's lifetime and re-renders
// whichever section elements currently exist from controller state.
import { getAppUpdateController, describeUpdateState } from "../core/app-update.js";
import { t, subscribeLanguage } from "./i18n.js";
import { announce } from "./live-announcer.js";

let sectionRefs = null;
let confirmDialogEl = null;
let confirmRefs = null;
let noticeEl = null;
let subscribed = false;
let lastAnnouncedNotice = false;

function controller() {
  return getAppUpdateController();
}

function formatVersion(version) {
  return version ? `v${version}` : t("update.versionUnknown");
}

function operationsText(operations) {
  return (operations || []).map((kind) => t(`update.operation.${kind}`)).join(", ");
}

function messageFor(vm) {
  const params = { ...vm.params };
  if (Array.isArray(params.operations)) params.operations = operationsText(params.operations);
  return t(vm.messageKey, params);
}

function waitingVersionText(state) {
  if (!state.waiting) return "";
  if (state.waiting.version) return t("update.waitingVersionValue", { version: state.waiting.version });
  if (state.waiting.versionStatus === "pending") return t("update.waitingVersionPending");
  return t("update.waitingVersionUnknown");
}

function ensureSubscribed() {
  const ctrl = controller();
  if (subscribed || !ctrl) return;
  subscribed = true;
  ctrl.subscribe(() => {
    renderSection();
    renderConfirmDialog();
    renderNotice();
  });
}

// Builds the section into `parent` (the Settings dialog). Safe to call on
// every Settings rebuild: the previous section's elements are simply
// dropped with the old dialog content; state lives in the controller.
export function renderAppUpdateSection(parent) {
  const section = document.createElement("div");
  section.className = "settings-section app-update-section";

  const heading = document.createElement("h4");
  heading.textContent = t("update.heading");
  section.appendChild(heading);

  const versions = document.createElement("dl");
  versions.className = "app-update-versions";

  const runningRow = document.createElement("div");
  const runningLabel = document.createElement("dt");
  runningLabel.textContent = t("update.runningVersion");
  const runningValue = document.createElement("dd");
  runningRow.appendChild(runningLabel);
  runningRow.appendChild(runningValue);

  const waitingRow = document.createElement("div");
  const waitingLabel = document.createElement("dt");
  waitingLabel.textContent = t("update.waitingVersion");
  const waitingValue = document.createElement("dd");
  waitingRow.appendChild(waitingLabel);
  waitingRow.appendChild(waitingValue);

  versions.appendChild(runningRow);
  versions.appendChild(waitingRow);
  section.appendChild(versions);

  // Dedicated live region for this section's status (polite: progress and
  // outcomes are informative, never interrupting).
  const statusEl = document.createElement("p");
  statusEl.className = "app-update-status";
  statusEl.setAttribute("role", "status");
  statusEl.setAttribute("aria-live", "polite");
  section.appendChild(statusEl);

  const noteEl = document.createElement("p");
  noteEl.className = "app-update-note placeholder-text";
  section.appendChild(noteEl);

  const actions = document.createElement("div");
  actions.className = "app-update-actions";

  const checkBtn = document.createElement("button");
  checkBtn.type = "button";
  checkBtn.className = "btn-secondary";
  checkBtn.textContent = t("update.check");
  checkBtn.addEventListener("click", () => {
    const ctrl = controller();
    if (ctrl) ctrl.checkForUpdates();
  });

  const applyBtn = document.createElement("button");
  applyBtn.type = "button";
  applyBtn.className = "btn-primary";
  applyBtn.addEventListener("click", () => handleApplyClick(applyBtn));

  actions.appendChild(checkBtn);
  actions.appendChild(applyBtn);
  section.appendChild(actions);

  const help = document.createElement("p");
  help.className = "app-update-help placeholder-text";
  help.textContent = t("update.help");
  section.appendChild(help);

  parent.appendChild(section);

  sectionRefs = { runningValue, waitingRow, waitingValue, statusEl, noteEl, checkBtn, applyBtn };
  ensureSubscribed();
  renderSection();
}

function renderSection() {
  if (!sectionRefs) return;
  const ctrl = controller();
  const { runningValue, waitingRow, waitingValue, statusEl, noteEl, checkBtn, applyBtn } = sectionRefs;

  if (!ctrl) {
    runningValue.textContent = t("update.versionUnknown");
    waitingRow.hidden = true;
    statusEl.textContent = t("update.status.initializing");
    noteEl.hidden = true;
    checkBtn.disabled = true;
    applyBtn.textContent = t("update.updateNow");
    applyBtn.disabled = true;
    return;
  }

  const state = ctrl.getState();
  const vm = describeUpdateState(state);

  runningValue.textContent = formatVersion(state.runningVersion);
  waitingRow.hidden = !state.waiting;
  waitingValue.textContent = waitingVersionText(state);

  const message = messageFor(vm);
  if (statusEl.textContent !== message) statusEl.textContent = message;
  statusEl.className = `app-update-status app-update-status--${vm.tone}`;

  if (vm.noteKey) {
    const params = { operations: operationsText(state.busyOperations) };
    noteEl.textContent = t(vm.noteKey, params);
    noteEl.hidden = false;
  } else {
    noteEl.textContent = "";
    noteEl.hidden = true;
  }

  checkBtn.disabled = !vm.canCheck;
  applyBtn.textContent = t(vm.applyKey);
  applyBtn.disabled = !vm.canApply;
}

async function handleApplyClick(triggerBtn) {
  const ctrl = controller();
  if (!ctrl) return;
  triggerBtn.disabled = true;
  const result = await ctrl.prepareActivation();
  if (result.ok) openConfirmDialog();
  else renderSection();
}

// --- Confirmation dialog --------------------------------------------------

function ensureConfirmDialog() {
  if (confirmDialogEl) return confirmDialogEl;
  confirmDialogEl = document.createElement("dialog");
  confirmDialogEl.className = "secondary-dialog settings-modal app-update-confirm-modal";
  confirmDialogEl.setAttribute("aria-labelledby", "app-update-confirm-title");
  confirmDialogEl.setAttribute("aria-describedby", "app-update-confirm-body");
  document.body.appendChild(confirmDialogEl);

  // Escape: a normal cancel, except while activation/reload is already in
  // flight (closing then would only hide progress, not stop it).
  confirmDialogEl.addEventListener("cancel", (event) => {
    const ctrl = controller();
    const activation = ctrl ? ctrl.getState().activation : "idle";
    if (activation === "activating" || activation === "reloading") event.preventDefault();
  });
  // Any close while still awaiting a decision counts as Cancel: the
  // session and the waiting update stay exactly as they were.
  confirmDialogEl.addEventListener("close", () => {
    const ctrl = controller();
    if (ctrl && ctrl.getState().activation === "confirming") ctrl.cancelActivation();
    if (sectionRefs && sectionRefs.applyBtn.isConnected) sectionRefs.applyBtn.focus();
  });

  subscribeLanguage(() => {
    if (confirmDialogEl.open) buildConfirmContent();
  });
  return confirmDialogEl;
}

function buildConfirmContent() {
  const ctrl = controller();
  const state = ctrl.getState();
  const reloadOnly = state.confirmMode === "reload";
  confirmDialogEl.innerHTML = "";

  const header = document.createElement("div");
  header.className = "settings-header";
  const title = document.createElement("h3");
  title.id = "app-update-confirm-title";
  title.textContent = t(reloadOnly ? "update.confirm.reloadTitle" : "update.confirm.title");
  header.appendChild(title);
  confirmDialogEl.appendChild(header);

  const body = document.createElement("div");
  body.id = "app-update-confirm-body";
  body.className = "app-update-confirm-body";

  if (!reloadOnly) {
    const versionsLine = document.createElement("p");
    versionsLine.textContent = t("update.confirm.versions", {
      running: formatVersion(state.runningVersion),
      next: state.waiting && state.waiting.version ? `v${state.waiting.version}` : t("update.confirm.versionNotReported"),
    });
    body.appendChild(versionsLine);
  }

  const list = document.createElement("ul");
  list.className = "app-update-confirm-list";
  ["update.confirm.reload", "update.confirm.loss", "update.confirm.copyFirst", "update.confirm.kept"].forEach(
    (key) => {
      const item = document.createElement("li");
      item.textContent = t(key);
      if (key === "update.confirm.loss") item.className = "app-update-confirm-loss";
      list.appendChild(item);
    }
  );
  body.appendChild(list);
  confirmDialogEl.appendChild(body);

  const statusEl = document.createElement("p");
  statusEl.className = "app-update-status";
  statusEl.setAttribute("role", "status");
  statusEl.setAttribute("aria-live", "polite");
  confirmDialogEl.appendChild(statusEl);

  const footer = document.createElement("div");
  footer.className = "app-update-actions app-update-confirm-actions";

  const cancelBtn = document.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.className = "btn-secondary";
  cancelBtn.textContent = t("common.cancel");
  cancelBtn.addEventListener("click", () => confirmDialogEl.close());

  const proceedBtn = document.createElement("button");
  proceedBtn.type = "button";
  proceedBtn.className = "btn-primary";
  proceedBtn.textContent = t(reloadOnly ? "update.confirm.proceedReload" : "update.confirm.proceed");
  proceedBtn.addEventListener("click", handleProceedClick);

  footer.appendChild(cancelBtn);
  footer.appendChild(proceedBtn);
  confirmDialogEl.appendChild(footer);

  confirmRefs = { statusEl, cancelBtn, proceedBtn };
  renderConfirmDialog();
}

function openConfirmDialog() {
  ensureConfirmDialog();
  buildConfirmContent();
  confirmDialogEl.showModal();
  // Safe default focus: Cancel, not the destructive reload.
  confirmRefs.cancelBtn.focus();
}

function renderConfirmDialog() {
  if (!confirmDialogEl || !confirmDialogEl.open || !confirmRefs) return;
  const state = controller().getState();
  const inFlight = state.activation === "activating" || state.activation === "reloading";
  confirmRefs.cancelBtn.disabled = inFlight;
  confirmRefs.proceedBtn.disabled = inFlight || state.activation !== "confirming";
  const message = inFlight ? messageFor(describeUpdateState(state)) : "";
  if (confirmRefs.statusEl.textContent !== message) confirmRefs.statusEl.textContent = message;
}

async function handleProceedClick() {
  const ctrl = controller();
  if (!ctrl || ctrl.getState().activation !== "confirming") return;
  confirmRefs.proceedBtn.disabled = true;
  confirmRefs.cancelBtn.disabled = true;
  const result = await ctrl.confirmActivation();
  // On success the page is reloading — leave the dialog showing progress.
  // On any failure close it; the Settings section shows what happened and
  // Update Now stays available for a retry when that is still possible.
  if (!result.ok && confirmDialogEl.open) confirmDialogEl.close();
}

// --- Page-level notice (outside Settings) --------------------------------

function renderNotice() {
  const ctrl = controller();
  if (!ctrl || typeof document === "undefined") return;
  const state = ctrl.getState();
  const show = state.activatedElsewhere || state.activation === "activatedPendingReload";
  if (!show) {
    if (noticeEl) noticeEl.hidden = true;
    lastAnnouncedNotice = false;
    return;
  }
  if (!noticeEl) {
    noticeEl = document.createElement("div");
    noticeEl.className = "app-update-notice";
    noticeEl.setAttribute("role", "alert");
    const header = document.getElementById("app-header");
    if (header && header.parentNode) header.parentNode.insertBefore(noticeEl, header.nextSibling);
    else document.body.prepend(noticeEl);
  }
  noticeEl.textContent = t(
    state.activatedElsewhere ? "update.notice.activatedElsewhere" : "update.notice.activatedPendingReload"
  );
  noticeEl.hidden = false;
  if (!lastAnnouncedNotice) {
    lastAnnouncedNotice = true;
    announce(noticeEl.textContent);
  }
}

// Called once from js/main.js after the controller is initialized, so the
// notice works even if Settings is never opened.
export function mountAppUpdateNotice() {
  ensureSubscribed();
  subscribeLanguage(() => renderNotice());
  renderNotice();
}
