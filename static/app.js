/**
 * Delta V1 application shell, tab router, PWA registration, and sync status.
 */

import {
  getServerBaseUrl,
  isStandaloneMobileApp,
  setServerBaseUrl,
  subscribeSyncStatus,
  syncNow,
} from "./api.js";
import { el } from "./dom.js";
import { renderGoalsView } from "./views/goals.js";
import { renderHistoryView } from "./views/history.js";
import { renderTodayView } from "./views/today.js";

const viewRoot = document.getElementById("view-root");
const bannerEl = document.getElementById("status-banner");
const syncPill = document.getElementById("sync-pill");
const syncLabel = document.getElementById("sync-label");
const tabButtons = Array.from(document.querySelectorAll(".tab-btn"));

let bannerTimer = null;
let currentView = "today";

function showBanner(message, type = "info") {
  if (bannerTimer) {
    clearTimeout(bannerTimer);
    bannerTimer = null;
  }
  bannerEl.textContent = message;
  bannerEl.className = `banner is-${type}`;
  bannerEl.hidden = false;

  if (type === "success" || type === "info") {
    bannerTimer = setTimeout(() => {
      bannerEl.hidden = true;
    }, 4500);
  }
}

function clearBanner() {
  if (bannerTimer) {
    clearTimeout(bannerTimer);
    bannerTimer = null;
  }
  bannerEl.hidden = true;
  bannerEl.textContent = "";
}

const VIEWS = {
  today: renderTodayView,
  goals: renderGoalsView,
  history: renderHistoryView,
};

async function navigateTo(viewName, { preserveBanner = false } = {}) {
  currentView = VIEWS[viewName] ? viewName : "today";
  const renderer = VIEWS[currentView];
  for (const btn of tabButtons) {
    btn.classList.toggle("is-active", btn.dataset.view === currentView);
  }
  if (!preserveBanner) clearBanner();

  try {
    await renderer(viewRoot, { showBanner, navigateTo });
  } catch (err) {
    showBanner(`Failed to load view: ${err.message}`, "error");
  }
}

function updateSyncBadge({ online, pendingCount }) {
  syncPill.classList.remove("is-online", "is-offline", "is-pending");
  if (pendingCount > 0) {
    syncPill.classList.add("is-pending");
    syncLabel.textContent = online
      ? `Syncing (${pendingCount})`
      : `Offline · ${pendingCount} pending`;
  } else if (!online) {
    syncPill.classList.add("is-offline");
    syncLabel.textContent = "Offline";
  } else {
    syncPill.classList.add("is-online");
    syncLabel.textContent = "Synced";
  }
}

function openMobileSyncDialog() {
  const existing = document.getElementById("sync-modal");
  if (existing) existing.remove();

  const urlInput = el("input", {
    type: "text",
    id: "sync-server-url",
    placeholder: "http://192.168.1.42:8765 or https://pc.tailnet.ts.net",
  });
  urlInput.value = getServerBaseUrl();

  const close = () => overlay.remove();

  const saveAndSync = async (event) => {
    event.preventDefault();
    try {
      setServerBaseUrl(urlInput.value);
      close();
      await runSyncFeedback();
    } catch (err) {
      showBanner(err.message, "error");
    }
  };

  const overlay = el("div", {
    id: "sync-modal",
    className: "modal-overlay",
    onClick: (event) => {
      if (event.target === overlay) close();
    },
  }, [
    el("div", { className: "modal-card", role: "dialog", "aria-modal": "true" }, [
      el("h2", { className: "section-title", textContent: "PC Sync Server" }),
      el("p", {
        className: "section-meta",
        textContent: "Leave blank to use Delta standalone offline on this phone, or enter your PC's LAN/Tailscale URL (started with --lan).",
      }),
      el("form", { onSubmit: saveAndSync }, [
        el("div", { className: "field", style: "margin-top: 12px;" }, [
          el("label", { className: "field-label", for: "sync-server-url", textContent: "PC Server URL" }),
          urlInput,
        ]),
        el("div", { className: "actions-row" }, [
          el("button", { type: "button", className: "btn", textContent: "Close", onClick: close }),
          el("button", { type: "submit", className: "btn btn-primary", textContent: "Save & Sync" }),
        ]),
      ]),
    ]),
  ]);

  document.body.appendChild(overlay);
  urlInput.focus();
}

async function runSyncFeedback() {
  syncPill.disabled = true;
  try {
    const result = await syncNow();
    if (result.synced) {
      const msg =
        result.appliedCount > 0
          ? `Synced ${result.appliedCount} offline change(s) with PC.`
          : "Connected and up to date with PC.";
      showBanner(msg, "success");
      await navigateTo(currentView, { preserveBanner: true });
    } else {
      showBanner("PC server unreachable. Changes stay safely saved on this device.", "info");
    }
  } catch (err) {
    showBanner(`Sync failed: ${err.message}`, "error");
  } finally {
    syncPill.disabled = false;
  }
}

async function handleManualSync() {
  if (isStandaloneMobileApp() || getServerBaseUrl()) {
    openMobileSyncDialog();
    return;
  }
  await runSyncFeedback();
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // Plain HTTP LAN origins may restrict service workers; app still runs normally.
    });
  });
}

for (const btn of tabButtons) {
  btn.addEventListener("click", () => {
    navigateTo(btn.dataset.view);
  });
}

syncPill.addEventListener("click", handleManualSync);
subscribeSyncStatus(updateSyncBadge);

window.addEventListener("online", () => {
  syncNow()
    .then((result) => {
      if (result.synced && result.appliedCount > 0) {
        showBanner(`Back online — synced ${result.appliedCount} offline change(s).`, "success");
        navigateTo(currentView, { preserveBanner: true });
      }
    })
    .catch(() => {});
});

registerServiceWorker();
navigateTo("today");
