/**
 * Service Worker for Delta PWA (shell v8).
 */

const CACHE_NAME = "delta-shell-v17";
const APP_SHELL = [
  "/",
  "/index.html",
  "/styles.css",
  "/core/app.js",
  "/core/api.js",
  "/core/offline_store.js",
  "/core/preferences.js",
  "/core/reminders.js",
  "/helpers/dom.js",
  "/helpers/doodles.js",
  "/helpers/icons.js",
  "/helpers/mindmap.js",
  "/helpers/charts.js",
  "/views/auth.js",
  "/views/today.js",
  "/views/goals.js",
  "/views/bucket_list.js",
  "/views/resources.js",
  "/views/time.js",
  "/views/schedule.js",
  "/views/reports.js",
  "/views/history.js",
  "/views/settings.js",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/apple-touch-icon.png",
  "/icons/icon.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        if (request.mode === "navigate") {
          const shell = await caches.match("/index.html");
          if (shell) return shell;
        }
        return new Response("Offline", { status: 503, statusText: "Offline" });
      })
  );
});
