/**
 * Delta application shell: sliding sidebar, expandable goal notes tree,
 * custom themes/preferences, auth gate, reminders, PWA & offline sync.
 */

import {
  createGoalSection,
  fetchAuthStatus,
  fetchGoals,
  fetchNotesTree,
  getServerBaseUrl,
  isStandaloneMobileApp,
  logoutAccount,
  setServerBaseUrl,
  subscribeSyncStatus,
  syncNow,
} from "./api.js";
import { el } from "../helpers/dom.js";
import { startDoodleBackground } from "../helpers/doodles.js";
import { iconEl } from "../helpers/icons.js";
import {
  ALL_SECTIONS,
  loadPreferences,
  setPreferencesScope,
  subscribePreferences,
  updatePreferences,
} from "./preferences.js";
import { startReminderEngine, stopReminderEngine } from "./reminders.js";
import { renderAuthView } from "../views/auth.js";
import { renderBucketListView } from "../views/bucket_list.js";
import { renderGoalsView } from "../views/goals.js";
import { renderHistoryView } from "../views/history.js";
import { renderReportsView } from "../views/reports.js";
import { renderResourcesView } from "../views/resources.js";
import { renderScheduleView } from "../views/schedule.js";
import { renderSettingsView } from "../views/settings.js";
import { renderTimeView } from "../views/time.js";
import { renderTodayView } from "../views/today.js";

const layoutEl = document.getElementById("layout");
const sidebarEl = document.getElementById("sidebar");
const sidebarBackdrop = document.getElementById("sidebar-backdrop");
const sidebarNav = document.getElementById("sidebar-nav");
const sidebarNotesWrap = document.getElementById("sidebar-notes-wrap");
const sidebarNotesTree = document.getElementById("sidebar-notes-tree");
const brandToggleBtn = document.getElementById("brand-toggle-btn");
const topbarIconStrip = document.getElementById("topbar-icon-strip");
const sidebarCloseBtn = document.getElementById("sidebar-close-btn");
const settingsNavBtn = document.getElementById("settings-nav-btn");
const settingsNavIcon = document.getElementById("settings-nav-icon");
const topbarTitle = document.getElementById("topbar-title");
const viewRoot = document.getElementById("view-root");
const bannerEl = document.getElementById("status-banner");
const syncPill = document.getElementById("sync-pill");
const syncLabel = document.getElementById("sync-label");
const accountLabel = document.getElementById("account-label");
const logoutBtn = document.getElementById("logout-btn");

settingsNavIcon.appendChild(iconEl("settings", 16));

let bannerTimer = null;
let currentView = "today";
let currentParams = {};
let currentUser = null;
let mobileDrawerOpen = false;
const expandedGoals = new Set();
const expandedSections = new Set();

const VIEWS = {
  today: { title: "Today", render: renderTodayView },
  goals: { title: "Goals & Deadlines", render: renderGoalsView },
  bucket: { title: "Bucket List", render: renderBucketListView },
  resources: { title: "Notes & Files", render: renderResourcesView },
  time: { title: "Time Recording", render: renderTimeView },
  schedule: { title: "Schedule & Reminders", render: renderScheduleView },
  reports: { title: "Progress Reports", render: renderReportsView },
  history: { title: "History / Log", render: renderHistoryView },
  settings: { title: "Appearance & Layout", render: renderSettingsView },
};

function isMobileViewport() {
  return window.innerWidth <= 860;
}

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
    }, 5500);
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

function syncSidebarLayout(prefs = loadPreferences()) {
  if (!currentUser) {
    layoutEl.classList.remove("sidebar-collapsed", "drawer-open");
    sidebarBackdrop.hidden = true;
    return;
  }
  if (isMobileViewport()) {
    layoutEl.classList.remove("sidebar-collapsed");
    layoutEl.classList.toggle("drawer-open", mobileDrawerOpen);
    sidebarBackdrop.hidden = !mobileDrawerOpen;
  } else {
    mobileDrawerOpen = false;
    sidebarBackdrop.hidden = true;
    layoutEl.classList.remove("drawer-open");
    layoutEl.classList.toggle("sidebar-collapsed", Boolean(prefs.sidebarCollapsed));
  }
}

function closeMobileDrawer() {
  if (isMobileViewport()) {
    mobileDrawerOpen = false;
    syncSidebarLayout();
  }
}

function renderSidebarNav(prefs = loadPreferences()) {
  const hidden = new Set(prefs.hiddenSections || []);
  sidebarNav.replaceChildren();
  topbarIconStrip.replaceChildren();

  for (const sec of ALL_SECTIONS) {
    if (hidden.has(sec.id)) continue;
    const isActive = currentView === sec.id;
    sidebarNav.appendChild(
      el(
        "button",
        {
          type: "button",
          className: `nav-item${isActive ? " is-active" : ""}`,
          onClick: () => {
            navigateTo(sec.id);
            closeMobileDrawer();
          },
        },
        [iconEl(sec.id, 16), el("span", { textContent: sec.label })]
      )
    );

    const iconWrap = iconEl(sec.id, 16);
    iconWrap.classList.add("strip-icon");
    topbarIconStrip.appendChild(
      el(
        "button",
        {
          type: "button",
          className: `strip-icon-btn${isActive ? " is-active" : ""}`,
          title: sec.label,
          "aria-label": sec.label,
          onClick: () => navigateTo(sec.id),
        },
        [iconWrap, el("span", { className: "strip-text-fallback", textContent: sec.label })]
      )
    );
  }

  settingsNavBtn.classList.toggle("is-active", currentView === "settings");
  sidebarNotesWrap.hidden = hidden.has("resources");
}

function renderSectionTreeNodes(goalId, sections, depth = 1) {
  const list = el("div", { className: "tree-children" });
  for (const sec of sections || []) {
    const key = `${goalId}:${sec.id}`;
    const hasChildren = Array.isArray(sec.children) && sec.children.length > 0;
    const isExpanded = expandedSections.has(key);
    const isActive =
      currentView === "resources" &&
      currentParams.goalId === goalId &&
      currentParams.sectionId === sec.id;

    const chevron = el(
      "button",
      {
        type: "button",
        className: `tree-toggle${hasChildren ? "" : " is-leaf"}`,
        "aria-label": isExpanded ? "Collapse" : "Expand",
        onClick: (event) => {
          event.stopPropagation();
          if (expandedSections.has(key)) expandedSections.delete(key);
          else expandedSections.add(key);
          refreshNotesTree();
        },
      },
      [iconEl(isExpanded ? "chevronDown" : "chevronRight", 13)]
    );

    const addChildBtn = el(
      "button",
      {
        type: "button",
        className: "tree-add-btn",
        title: `Add sub-section under ${sec.title}`,
        textContent: "+",
        onClick: async (event) => {
          event.stopPropagation();
          const title = window.prompt(`New sub-section under "${sec.title}":`);
          if (!title || !title.trim()) return;
          try {
            const { section } = await createGoalSection(goalId, {
              title: title.trim(),
              parentSectionId: sec.id,
            });
            expandedGoals.add(goalId);
            expandedSections.add(key);
            await refreshNotesTree();
            await navigateTo("resources", { params: { goalId, sectionId: section.id } });
            closeMobileDrawer();
          } catch (err) {
            showBanner(err.message, "error");
          }
        },
      }
    );

    const row = el(
      "div",
      {
        className: `tree-row${isActive ? " is-active" : ""}`,
        style: `padding-left: ${8 + depth * 12}px;`,
        onClick: () => {
          navigateTo("resources", { params: { goalId, sectionId: sec.id } });
          closeMobileDrawer();
        },
      },
      [chevron, iconEl("file", 13), el("span", { className: "tree-label", textContent: sec.title }), addChildBtn]
    );

    list.appendChild(row);
    if (hasChildren && isExpanded) {
      list.appendChild(renderSectionTreeNodes(goalId, sec.children, depth + 1));
    }
  }
  return list;
}

async function refreshNotesTree() {
  if (!currentUser) return;
  try {
    const { tree } = await fetchNotesTree();
    sidebarNotesTree.replaceChildren();
    if (!tree || tree.length === 0) {
      sidebarNotesTree.appendChild(
        el("div", { className: "tree-empty", textContent: "No goals yet" })
      );
      return;
    }

    for (const node of tree) {
      const isExpanded = expandedGoals.has(node.goal_id);
      const isActive =
        currentView === "resources" &&
        currentParams.goalId === node.goal_id &&
        !currentParams.sectionId;

      const toggleBtn = el(
        "button",
        {
          type: "button",
          className: "tree-toggle",
          "aria-label": isExpanded ? "Collapse goal notes" : "Expand goal notes",
          onClick: (event) => {
            event.stopPropagation();
            if (expandedGoals.has(node.goal_id)) expandedGoals.delete(node.goal_id);
            else expandedGoals.add(node.goal_id);
            refreshNotesTree();
          },
        },
        [iconEl(isExpanded ? "chevronDown" : "chevronRight", 13)]
      );

      const addSubBtn = el(
        "button",
        {
          type: "button",
          className: "tree-add-btn",
          title: `Add sub-section to ${node.title}`,
          textContent: "+",
          onClick: async (event) => {
            event.stopPropagation();
            const title = window.prompt(`New sub-section under "${node.title}":`);
            if (!title || !title.trim()) return;
            try {
              const { section } = await createGoalSection(node.goal_id, {
                title: title.trim(),
              });
              expandedGoals.add(node.goal_id);
              await refreshNotesTree();
              await navigateTo("resources", {
                params: { goalId: node.goal_id, sectionId: section.id },
              });
              closeMobileDrawer();
            } catch (err) {
              showBanner(err.message, "error");
            }
          },
        }
      );

      const row = el(
        "div",
        {
          className: `tree-row${isActive ? " is-active" : ""}`,
          onClick: () => {
            expandedGoals.add(node.goal_id);
            navigateTo("resources", { params: { goalId: node.goal_id, sectionId: null } });
            closeMobileDrawer();
          },
        },
        [toggleBtn, iconEl("folder", 14), el("span", { className: "tree-label", textContent: node.title }), addSubBtn]
      );

      sidebarNotesTree.appendChild(row);
      if (isExpanded) {
        if (node.sections && node.sections.length > 0) {
          sidebarNotesTree.appendChild(renderSectionTreeNodes(node.goal_id, node.sections, 1));
        } else {
          sidebarNotesTree.appendChild(
            el("div", { className: "tree-empty tree-empty-nested", textContent: "No sub-sections" })
          );
        }
      }
    }
  } catch {
    // Keep last rendered tree if offline/errored.
  }
}

function setAuthenticatedChrome(user) {
  currentUser = user;
  const signedIn = Boolean(user);
  sidebarEl.hidden = !signedIn;
  brandToggleBtn.hidden = !signedIn;
  topbarIconStrip.hidden = !signedIn;
  syncPill.hidden = !signedIn;
  accountLabel.textContent = signedIn ? `@${user.username}` : "";
  setPreferencesScope(signedIn ? user.id : "global");
  syncSidebarLayout();
  renderSidebarNav();
  if (!signedIn) {
    topbarTitle.textContent = "Delta";
  }
}

async function navigateTo(viewName, { preserveBanner = false, params = {} } = {}) {
  if (!currentUser) return;
  const entry = VIEWS[viewName] ? viewName : "today";
  currentView = entry;
  currentParams = params || {};
  topbarTitle.textContent = VIEWS[entry].title;
  renderSidebarNav();
  if (!preserveBanner) clearBanner();

  try {
    await VIEWS[entry].render(viewRoot, {
      showBanner,
      navigateTo,
      params: currentParams,
      refreshNotesTree,
    });
    if (entry === "goals" || entry === "resources") {
      refreshNotesTree();
    }
  } catch (err) {
    if (err.status === 401) {
      stopReminderEngine();
      setAuthenticatedChrome(null);
      await boot({ preserveBanner: true });
      showBanner("Your session expired. Please sign in again.", "info");
      return;
    }
    showBanner(`Failed to load view: ${err.message}`, "error");
  }
}

function updateSyncBadge({ online, pendingCount }) {
  syncPill.classList.remove("is-online", "is-offline", "is-pending");
  if (pendingCount > 0) {
    syncPill.classList.add("is-pending");
    syncLabel.textContent = online
      ? `Syncing (${pendingCount})`
      : `Offline · ${pendingCount}`;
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

  const overlay = el(
    "div",
    {
      id: "sync-modal",
      className: "modal-overlay",
      onClick: (event) => {
        if (event.target === overlay) close();
      },
    },
    [
      el("div", { className: "modal-card", role: "dialog", "aria-modal": "true" }, [
        el("h2", { className: "section-title", textContent: "PC Sync Server" }),
        el("p", {
          className: "section-meta hint-text",
          textContent:
            "Leave blank to use Delta standalone offline on this phone, or enter your PC's LAN/Tailscale URL (started with --lan).",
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
    ]
  );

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
      await refreshNotesTree();
      await navigateTo(currentView, { preserveBanner: true, params: currentParams });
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
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}

async function enterApp(user, { preserveBanner = false } = {}) {
  setAuthenticatedChrome(user);
  startReminderEngine((message) => showBanner(message, "info"));
  const prefs = loadPreferences();
  const visible = ALL_SECTIONS.find((s) => !prefs.hiddenSections.includes(s.id));
  let initialView = visible ? visible.id : "settings";

  // New users with no goals yet land directly on Goals instead of an empty Today screen.
  if (!prefs.hiddenSections.includes("goals")) {
    try {
      const { goals } = await fetchGoals("all");
      if (Array.isArray(goals) && goals.length === 0) {
        initialView = "goals";
      }
    } catch {
      // Keep default visible view if goals check fails.
    }
  }

  await refreshNotesTree();
  await navigateTo(initialView, { preserveBanner });
}

async function boot({ preserveBanner = false } = {}) {
  setPreferencesScope("global");
  const status = await fetchAuthStatus();
  if (status.authenticated && status.user) {
    await enterApp(status.user, { preserveBanner });
    return;
  }
  stopReminderEngine();
  setAuthenticatedChrome(null);
  renderAuthView(viewRoot, {
    hasUsers: status.has_users,
    hasLegacyData: status.has_legacy_data,
    isOffline: status.offline,
    showBanner,
    onAuthenticated: async (user) => {
      await enterApp(user, { preserveBanner: true });
    },
  });
}

// Events
brandToggleBtn.addEventListener("click", () => {
  if (isMobileViewport()) {
    mobileDrawerOpen = !mobileDrawerOpen;
    syncSidebarLayout();
  } else {
    const prefs = loadPreferences();
    updatePreferences({ sidebarCollapsed: !prefs.sidebarCollapsed });
  }
});

sidebarCloseBtn.addEventListener("click", () => {
  if (isMobileViewport()) {
    mobileDrawerOpen = false;
    syncSidebarLayout();
  } else {
    updatePreferences({ sidebarCollapsed: true });
  }
});

sidebarBackdrop.addEventListener("click", closeMobileDrawer);

settingsNavBtn.addEventListener("click", () => {
  navigateTo("settings");
  closeMobileDrawer();
});

syncPill.addEventListener("click", handleManualSync);

logoutBtn.addEventListener("click", async () => {
  stopReminderEngine();
  await logoutAccount();
  clearBanner();
  await boot();
});

subscribeSyncStatus(updateSyncBadge);
subscribePreferences((prefs) => {
  syncSidebarLayout(prefs);
  renderSidebarNav(prefs);
});

window.addEventListener("resize", () => syncSidebarLayout());

window.addEventListener("online", () => {
  if (!currentUser) return;
  syncNow()
    .then((result) => {
      if (result.synced && result.appliedCount > 0) {
        showBanner(`Back online — synced ${result.appliedCount} offline change(s).`, "success");
        refreshNotesTree();
        navigateTo(currentView, { preserveBanner: true, params: currentParams });
      }
    })
    .catch(() => {});
});

startDoodleBackground("doodle-canvas");
registerServiceWorker();
boot();
