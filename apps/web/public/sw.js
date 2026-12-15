/* Maxora POS app service worker.
 * Deliberately minimal: it makes the app installable and never caches pages or API
 * responses, so staff can never be served a stale screen or stale orders.
 * Offline behaviour is unchanged from before. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
// A fetch handler is what Chrome looks for; every request simply goes to the network.
self.addEventListener("fetch", () => {});
