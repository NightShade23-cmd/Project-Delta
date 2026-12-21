/**
 * Offline-first local snapshot cache and ordered sync queue for Delta V1.
 *
 * Uses the exact `delta_data.json` schema (`{ goals, daily_logs }`) locally
 * in localStorage when the PC server is unreachable, then replays queued
 * operations cleanly via `POST /api/sync` on reconnect.
 */

const SNAPSHOT_KEY = "delta_v1_snapshot";
const OUTBOX_KEY = "delta_v1_outbox";
const LAST_SYNC_KEY = "delta_v1_last_sync";
const SERVER_URL_KEY = "delta_v1_server_url";

const VALID_STATUSES = new Set(["active", "completed", "paused"]);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const listeners = new Set();
let isOnline = true;
let syncInFlight = null;

class HttpApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "HttpApiError";
    this.status = status;
  }
}

export function localTodayIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function loadSnapshot() {
  const raw = readJson(SNAPSHOT_KEY, null);
  if (raw && Array.isArray(raw.goals) && Array.isArray(raw.daily_logs)) {
    return raw;
  }
  return { goals: [], daily_logs: [] };
}

function saveSnapshot(data) {
  writeJson(SNAPSHOT_KEY, {
    goals: Array.isArray(data.goals) ? data.goals : [],
    daily_logs: Array.isArray(data.daily_logs) ? data.daily_logs : [],
  });
}

function loadOutbox() {
  const raw = readJson(OUTBOX_KEY, []);
  return Array.isArray(raw) ? raw : [];
}

function saveOutbox(ops) {
  writeJson(OUTBOX_KEY, ops);
}

function emitStatus() {
  const state = getSyncStatus();
  for (const fn of listeners) {
    fn(state);
  }
}

export function getSyncStatus() {
  return {
    online: isOnline,
    pendingCount: loadOutbox().length,
    lastSync: localStorage.getItem(LAST_SYNC_KEY) || null,
  };
}

export function subscribeSyncStatus(listener) {
  listeners.add(listener);
  listener(getSyncStatus());
  return () => listeners.delete(listener);
}

function markOnline() {
  isOnline = true;
  localStorage.setItem(LAST_SYNC_KEY, new Date().toISOString());
  emitStatus();
}

function markOffline() {
  isOnline = false;
  emitStatus();
}

function isNetworkFailure(err) {
  return !(err instanceof HttpApiError);
}

export function getServerBaseUrl() {
  return (localStorage.getItem(SERVER_URL_KEY) || "").trim().replace(/\/+$/, "");
}

export function setServerBaseUrl(url) {
  const cleaned = String(url || "").trim().replace(/\/+$/, "");
  if (cleaned && !/^https?:\/\//i.test(cleaned)) {
    throw new Error("Server URL must start with http:// or https://");
  }
  if (cleaned) {
    localStorage.setItem(SERVER_URL_KEY, cleaned);
  } else {
    localStorage.removeItem(SERVER_URL_KEY);
  }
  emitStatus();
  return cleaned;
}

export function isStandaloneMobileApp() {
  return Boolean(
    window.Capacitor &&
      typeof window.Capacitor.isNativePlatform === "function" &&
      window.Capacitor.isNativePlatform()
  );
}

function apiUrl(path) {
  const base = getServerBaseUrl();
  return base ? `${base}${path}` : path;
}

async function rawFetchJson(url, options = {}) {
  if (isStandaloneMobileApp() && !getServerBaseUrl()) {
    throw new TypeError("No PC server URL configured (standalone offline mode).");
  }
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 5000);
  let response;
  try {
    response = await fetch(apiUrl(url), {
      headers: {
        "Content-Type": "application/json",
        ...(options.headers || {}),
      },
      signal: controller.signal,
      ...options,
    });
  } finally {
    clearTimeout(timeoutId);
  }

  let payload = {};
  try {
    payload = await response.json();
  } catch {
    payload = {};
  }

  if (!response.ok) {
    throw new HttpApiError(payload.error || `Request failed (${response.status})`, response.status);
  }
  return payload;
}

function validateDateOrNull(value, fieldName) {
  if (value === null || value === undefined) return null;
  const cleaned = String(value).trim();
  if (cleaned === "") return null;
  if (!ISO_DATE_RE.test(cleaned)) {
    throw new Error(`${fieldName} must use YYYY-MM-DD format.`);
  }
  return cleaned;
}

function generateTempGoalId() {
  const rand = Math.random().toString(36).slice(2, 6);
  return `g_tmp_${Date.now().toString(36)}_${rand}`;
}

function summarizeAttendance(attendance) {
  const values = Object.values(attendance || {});
  const total = values.length;
  const present = values.filter((s) => s === "present").length;
  return { present, total, label: `${present}/${total} Present` };
}

function buildHistoryResponse(data, { date = "", goalId = "" } = {}) {
  const goalsById = new Map(data.goals.map((g) => [g.id, g]));
  const sorted = [...data.daily_logs].sort((a, b) => (b.date || "").localeCompare(a.date || ""));

  const logs = [];
  for (const entry of sorted) {
    if (date && entry.date !== date) continue;
    const attendance = entry.attendance || {};
    if (goalId && !(goalId in attendance)) continue;

    const attendanceEntries = Object.entries(attendance).map(([gid, status]) => {
      const goal = goalsById.get(gid);
      const title = goal ? goal.title : gid;
      const statusLabel = status === "present" ? "Present" : "Missed";
      return {
        goal_id: gid,
        title,
        status,
        status_label: statusLabel,
        display: `${title}: ${statusLabel}`,
        goal_found: Boolean(goal),
      };
    });

    logs.push({
      date: entry.date || "",
      attendance: { ...attendance },
      attendance_summary: summarizeAttendance(attendance),
      attendance_entries: attendanceEntries,
      goods: entry.goods || "",
      bads: entry.bads || "",
      notes: entry.notes || "",
    });
  }

  return { logs, goals: [...data.goals] };
}

function queueOperation(op) {
  const outbox = loadOutbox();
  if (
    op.type === "upsert_log" &&
    outbox.length > 0 &&
    outbox[outbox.length - 1].type === "upsert_log" &&
    outbox[outbox.length - 1].payload.date === op.payload.date
  ) {
    outbox[outbox.length - 1] = op;
  } else {
    outbox.push(op);
  }
  saveOutbox(outbox);
  emitStatus();
}

export async function syncNow() {
  if (syncInFlight) return syncInFlight;

  syncInFlight = (async () => {
    const outbox = loadOutbox();
    try {
      if (outbox.length > 0) {
        const result = await rawFetchJson("/api/sync", {
          method: "POST",
          body: JSON.stringify({ operations: outbox }),
        });
        saveSnapshot({ goals: result.goals, daily_logs: result.daily_logs });
        saveOutbox([]);
        markOnline();
        return {
          synced: true,
          appliedCount: result.applied_count || 0,
          idMap: result.id_map || {},
        };
      }

      const fresh = await rawFetchJson("/api/data");
      saveSnapshot({ goals: fresh.goals, daily_logs: fresh.daily_logs });
      markOnline();
      return { synced: true, appliedCount: 0, idMap: {} };
    } catch (err) {
      if (isNetworkFailure(err)) {
        markOffline();
        return { synced: false, appliedCount: 0, offline: true };
      }
      throw err;
    } finally {
      syncInFlight = null;
    }
  })();

  return syncInFlight;
}

async function refreshCacheQuietly() {
  if (loadOutbox().length > 0) {
    await syncNow();
    return;
  }
  try {
    const fresh = await rawFetchJson("/api/data");
    saveSnapshot({ goals: fresh.goals, daily_logs: fresh.daily_logs });
    markOnline();
  } catch (err) {
    if (isNetworkFailure(err)) markOffline();
  }
}

export async function loadToday() {
  if (loadOutbox().length > 0) {
    await syncNow();
  }
  if (loadOutbox().length === 0) {
    try {
      const payload = await rawFetchJson("/api/today");
      markOnline();
      refreshCacheQuietly();
      return payload;
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      markOffline();
    }
  }

  const data = loadSnapshot();
  const today = localTodayIso();
  const activeGoals = data.goals.filter((g) => g.status === "active");
  const log = data.daily_logs.find((entry) => entry.date === today) || null;
  return { date: today, active_goals: activeGoals, log };
}

export async function submitTodayLog(body) {
  if (loadOutbox().length === 0) {
    try {
      const payload = await rawFetchJson("/api/today", {
        method: "POST",
        body: JSON.stringify(body),
      });
      await refreshCacheQuietly();
      return payload;
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      markOffline();
    }
  }

  const data = loadSnapshot();
  const today = localTodayIso();
  const activeGoals = data.goals.filter((g) => g.status === "active");
  const activeIds = new Set(activeGoals.map((g) => g.id));
  const submitted = body.attendance || {};

  for (const goal of activeGoals) {
    const val = submitted[goal.id];
    if (val !== "present" && val !== "missed") {
      throw new Error(`Please mark attendance (present or missed) for active goal: ${goal.title}.`);
    }
  }

  const cleanGoods = String(body.goods || "").trim();
  const cleanBads = String(body.bads || "").trim();
  const cleanNotes = String(body.notes || "").trim();

  const existing = data.daily_logs.find((entry) => entry.date === today);
  let created = false;
  let logEntry;

  if (existing) {
    const merged = {};
    for (const [gid, status] of Object.entries(existing.attendance || {})) {
      if (!activeIds.has(gid)) merged[gid] = status;
    }
    Object.assign(merged, submitted);
    existing.attendance = merged;
    existing.goods = cleanGoods;
    existing.bads = cleanBads;
    existing.notes = cleanNotes;
    logEntry = existing;
  } else {
    created = true;
    logEntry = {
      date: today,
      attendance: { ...submitted },
      goods: cleanGoods,
      bads: cleanBads,
      notes: cleanNotes,
    };
    data.daily_logs.push(logEntry);
  }

  saveSnapshot(data);
  queueOperation({
    type: "upsert_log",
    payload: {
      date: today,
      attendance: { ...logEntry.attendance },
      goods: cleanGoods,
      bads: cleanBads,
      notes: cleanNotes,
    },
  });

  return {
    log: logEntry,
    created,
    offline: true,
    message: created
      ? `Saved locally for ${today} (will sync when PC server is reachable).`
      : `Updated today's local log for ${today} (will sync when PC server is reachable).`,
  };
}

export async function loadGoals(status = "all") {
  if (loadOutbox().length > 0) {
    await syncNow();
  }
  if (loadOutbox().length === 0) {
    try {
      const query = status && status !== "all" ? `?status=${encodeURIComponent(status)}` : "";
      const payload = await rawFetchJson(`/api/goals${query}`);
      markOnline();
      if (status === "all") {
        refreshCacheQuietly();
      }
      return payload;
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      markOffline();
    }
  }

  const data = loadSnapshot();
  const goals =
    !status || status === "all"
      ? [...data.goals]
      : data.goals.filter((g) => g.status === status);
  return { today: localTodayIso(), goals };
}

export async function submitNewGoal(body) {
  if (loadOutbox().length === 0) {
    try {
      const payload = await rawFetchJson("/api/goals", {
        method: "POST",
        body: JSON.stringify(body),
      });
      await refreshCacheQuietly();
      return payload;
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      markOffline();
    }
  }

  const title = String(body.title || "").trim();
  if (!title) throw new Error("title is required.");

  const today = localTodayIso();
  const startDate = validateDateOrNull(body.start_date, "start_date") || today;
  const deadline = validateDateOrNull(body.deadline, "deadline");
  const status = String(body.status || "active").trim().toLowerCase();
  if (!VALID_STATUSES.has(status)) {
    throw new Error("status must be one of: active, completed, paused.");
  }

  const tempId = generateTempGoalId();
  const goal = {
    id: tempId,
    title,
    start_date: startDate,
    deadline,
    status,
  };

  const data = loadSnapshot();
  data.goals.push(goal);
  saveSnapshot(data);

  queueOperation({
    type: "add_goal",
    temp_id: tempId,
    payload: { title, start_date: startDate, deadline, status },
  });

  return { goal, offline: true };
}

export async function patchGoalStatus(goalId, status) {
  if (loadOutbox().length === 0) {
    try {
      const payload = await rawFetchJson(`/api/goals/${encodeURIComponent(goalId)}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      await refreshCacheQuietly();
      return payload;
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      markOffline();
    }
  }

  const normalized = String(status || "").trim().toLowerCase();
  if (!VALID_STATUSES.has(normalized)) {
    throw new Error("status must be one of: active, completed, paused.");
  }

  const data = loadSnapshot();
  const goal = data.goals.find((g) => g.id === goalId);
  if (!goal) throw new Error(`Goal not found: ${goalId}`);
  goal.status = normalized;
  saveSnapshot(data);

  queueOperation({
    type: "update_status",
    payload: { goal_id: goalId, status: normalized },
  });

  return { goal, offline: true };
}

export async function patchGoalDeadline(goalId, deadline) {
  if (loadOutbox().length === 0) {
    try {
      const payload = await rawFetchJson(`/api/goals/${encodeURIComponent(goalId)}/deadline`, {
        method: "PATCH",
        body: JSON.stringify({ deadline }),
      });
      await refreshCacheQuietly();
      return payload;
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      markOffline();
    }
  }

  const normalized = validateDateOrNull(deadline, "deadline");
  const data = loadSnapshot();
  const goal = data.goals.find((g) => g.id === goalId);
  if (!goal) throw new Error(`Goal not found: ${goalId}`);
  goal.deadline = normalized;
  saveSnapshot(data);

  queueOperation({
    type: "update_deadline",
    payload: { goal_id: goalId, deadline: normalized },
  });

  return { goal, offline: true };
}

export async function postGoalResetStart(goalId) {
  if (loadOutbox().length === 0) {
    try {
      const payload = await rawFetchJson(`/api/goals/${encodeURIComponent(goalId)}/reset-start`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      await refreshCacheQuietly();
      return payload;
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      markOffline();
    }
  }

  const today = localTodayIso();
  const data = loadSnapshot();
  const goal = data.goals.find((g) => g.id === goalId);
  if (!goal) throw new Error(`Goal not found: ${goalId}`);
  goal.start_date = today;
  saveSnapshot(data);

  queueOperation({
    type: "reset_start",
    payload: { goal_id: goalId, date: today },
  });

  return { goal, offline: true };
}

export async function loadHistory({ date = "", goalId = "" } = {}) {
  if (loadOutbox().length > 0) {
    await syncNow();
  }
  if (loadOutbox().length === 0) {
    try {
      const params = new URLSearchParams();
      if (date) params.set("date", date);
      if (goalId) params.set("goal_id", goalId);
      const query = params.toString();
      const payload = await rawFetchJson(`/api/history${query ? `?${query}` : ""}`);
      markOnline();
      return payload;
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      markOffline();
    }
  }

  return buildHistoryResponse(loadSnapshot(), { date, goalId });
}

export function exportSnapshotJson() {
  const snapshot = loadSnapshot();
  const content = `${JSON.stringify(snapshot, null, 2)}\n`;
  const blob = new Blob([content], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "delta_data.json";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
