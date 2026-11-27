// In-flight operational work tracker (v1.3.2).
//
// The user-confirmed application update (js/core/app-update.js) must never
// activate/reload while an upload, cleaning, or a List DT operation is running. Rather
// than a separate "busy" flag that individual UI buttons would have to
// remember to set, the operations themselves are wrapped at their source:
//   - addFiles()                        (js/ui/shift-bucket.js)
//   - runCleaning()                     (js/core/cleaning-orchestrator.js)
//   - refreshFromEndpointInBackground() (js/core/list-dt-manager.js)
//   - upsertLocalDtMappings()           (js/core/list-dt-manager.js)
//   - syncDtMappingsToGoogleSheet()     (js/core/list-dt-manager.js)
// so every caller — current or future — is covered by construction.
//
// Presentation/bookkeeping only: trackOperation() returns exactly what the
// wrapped function returns (or rethrows exactly what it throws) and never
// alters arguments, results, timing, or ordering of the wrapped work.

export const OPERATION = Object.freeze({
  UPLOAD_PROCESSING: "uploadProcessing",
  CLEANING: "cleaning",
  LIST_DT_UPDATE: "listDtUpdate",
  LIST_DT_SAVE: "listDtSave",
  LIST_DT_SYNC: "listDtSync",
});

const activeCounts = new Map();
const listeners = new Set();

function notify() {
  const snapshot = getActiveOperations();
  listeners.forEach((fn) => {
    try {
      fn(snapshot);
    } catch (error) {
      console.error("Operation activity listener failed:", error);
    }
  });
}

function begin(kind) {
  activeCounts.set(kind, (activeCounts.get(kind) || 0) + 1);
  notify();
}

function end(kind) {
  const next = (activeCounts.get(kind) || 0) - 1;
  if (next > 0) activeCounts.set(kind, next);
  else activeCounts.delete(kind);
  notify();
}

// Runs fn() as one tracked operation of the given kind. Overlapping calls
// of the same kind are reference-counted, so a stale cleaning run that
// finishes after a newer one started never clears the newer run's state.
export async function trackOperation(kind, fn) {
  begin(kind);
  try {
    return await fn();
  } finally {
    end(kind);
  }
}

// Distinct operation kinds currently in flight, in a stable order.
export function getActiveOperations() {
  return Object.values(OPERATION).filter((kind) => activeCounts.has(kind));
}

export function isOperationInProgress() {
  return activeCounts.size > 0;
}

export function subscribeOperations(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
