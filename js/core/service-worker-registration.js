// OFFLINE-2 Service Worker registration bootstrap.
//
// Registration is entirely best-effort and non-blocking: it is
// feature-detected, called after normal application bootstrap, and its
// success/failure never gates cleaning startup or any other business
// state. Nothing here caches, precaches, or alters application data —
// the actual app-shell caching strategy lives entirely in
// ./service-worker.js.
//
// v1.3.2: the single registration promise is memoized and returned so the
// user-controlled update feature (js/core/app-update.js) reuses this exact
// registration instead of registering a second time. It resolves to the
// ServiceWorkerRegistration, or to null when service workers are
// unsupported or registration failed — it never rejects.
let registrationPromise = null;

export function registerServiceWorker() {
  if (registrationPromise) return registrationPromise;
  if (!("serviceWorker" in navigator)) {
    registrationPromise = Promise.resolve(null);
    return registrationPromise;
  }
  // Registration itself requires a secure context (https:, or the
  // http://localhost / http://127.0.0.1 exception browsers already grant
  // for local development) — on any other origin, .register() rejects on
  // its own and the catch below swallows it, exactly like any other
  // registration failure. The relative script URL keeps the registration
  // scoped to whatever directory the app is deployed under.
  registrationPromise = navigator.serviceWorker.register("./service-worker.js").catch((error) => {
    console.warn("Service worker registration failed (non-blocking):", error);
    return null;
  });
  return registrationPromise;
}
