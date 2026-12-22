/**
 * Offline-first local snapshot cache, per-user session state, and sync queue
 * for Delta V2.
 */

const TOKEN_KEY = "delta_v2_auth_token";
const USER_KEY = "delta_v2_auth_user";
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

export function getAuthToken() {
  return localStorage.getItem(TOKEN_KEY) || "";
}

export function getStoredUser() {
  return readJson(USER_KEY, null);
}

function saveSession(user, token) {
  if (user) {
    writeJson(USER_KEY, user);
  } else {
    localStorage.removeItem(USER_KEY);
  }
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

function userScope() {
  const user = getStoredUser();
  return user && user.id ? user.id : "anon";
}

function snapshotKey() {
  return `delta_v2_snapshot_${userScope()}`;
}

function outboxKey() {
  return `delta_v2_outbox_${userScope()}`;
}

function lastSyncKey() {
  return `delta_v2_last_sync_${userScope()}`;
}

function emptySnapshot() {
  return {
    goals: [],
    daily_logs: [],
    goal_notes: {},
    schedules: [],
    time_logs: [],
    bucket_list: [],
  };
}

function loadSnapshot() {
  const raw = readJson(snapshotKey(), null);
  if (raw && Array.isArray(raw.goals) && Array.isArray(raw.daily_logs)) {
    return {
      ...emptySnapshot(),
      ...raw,
      goal_notes: raw.goal_notes && typeof raw.goal_notes === "object" ? raw.goal_notes : {},
      schedules: Array.isArray(raw.schedules) ? raw.schedules : [],
      time_logs: Array.isArray(raw.time_logs) ? raw.time_logs : [],
      bucket_list: Array.isArray(raw.bucket_list) ? raw.bucket_list : [],
    };
  }
  return emptySnapshot();
}

function saveSnapshot(data) {
  writeJson(snapshotKey(), {
    goals: Array.isArray(data.goals) ? data.goals : [],
    daily_logs: Array.isArray(data.daily_logs) ? data.daily_logs : [],
    goal_notes: data.goal_notes && typeof data.goal_notes === "object" ? data.goal_notes : {},
    schedules: Array.isArray(data.schedules) ? data.schedules : [],
    time_logs: Array.isArray(data.time_logs) ? data.time_logs : [],
    bucket_list: Array.isArray(data.bucket_list) ? data.bucket_list : [],
  });
}

function loadOutbox() {
  const raw = readJson(outboxKey(), []);
  return Array.isArray(raw) ? raw : [];
}

function saveOutbox(ops) {
  writeJson(outboxKey(), ops);
}

function emitStatus() {
  const state = getSyncStatus();
  for (const fn of listeners) fn(state);
}

export function getSyncStatus() {
  return {
    online: isOnline,
    pendingCount: loadOutbox().length,
    lastSync: localStorage.getItem(lastSyncKey()) || null,
  };
}

export function subscribeSyncStatus(listener) {
  listeners.add(listener);
  listener(getSyncStatus());
  return () => listeners.delete(listener);
}

function markOnline() {
  isOnline = true;
  localStorage.setItem(lastSyncKey(), new Date().toISOString());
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
  if (isLocalOfflineUser()) {
    throw new TypeError("Using Delta offline on this device.");
  }
  if (isStandaloneMobileApp() && !getServerBaseUrl()) {
    throw new TypeError("No PC server URL configured (standalone offline mode).");
  }
  const token = getAuthToken();
  const headers = {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 5000);
  let response;
  try {
    response = await fetch(apiUrl(url), {
      credentials: "include",
      signal: controller.signal,
      ...options,
      headers,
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

function generateTempId(prefix) {
  const rand = Math.random().toString(36).slice(2, 6);
  return `${prefix}_tmp_${Date.now().toString(36)}_${rand}`;
}

export function formatDuration(minutes) {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  const hours = Math.floor(total / 60);
  const rem = total % 60;
  if (hours === 0) return `${rem}m`;
  if (rem === 0) return `${hours}h`;
  return `${hours}h ${rem}m`;
}

// --- Auth ---

export async function fetchAuthStatus() {
  if (isLocalOfflineUser()) {
    markOffline();
    return {
      has_users: false,
      has_legacy_data: false,
      authenticated: true,
      user: getStoredUser(),
      offline: true,
    };
  }
  try {
    const status = await rawFetchJson("/api/auth/status");
    markOnline();
    if (status.authenticated && status.user) {
      writeJson(USER_KEY, status.user);
    }
    return { ...status, offline: false };
  } catch (err) {
    if (isNetworkFailure(err)) {
      markOffline();
      const stored = getStoredUser();
      return {
        has_users: Boolean(stored),
        has_legacy_data: false,
        authenticated: Boolean(stored),
        user: stored,
        offline: true,
      };
    }
    throw err;
  }
}

export async function registerAccount({ username, password, displayName }) {
  const result = await rawFetchJson("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({
      username,
      password,
      display_name: displayName,
    }),
  });
  saveSession(result.user, result.token);
  await refreshCacheQuietly();
  return result;
}

export async function loginAccount({ username, password }) {
  const result = await rawFetchJson("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username, password }),
  });
  saveSession(result.user, result.token);
  await refreshCacheQuietly();
  return result;
}

export async function logoutAccount() {
  if (!isLocalOfflineUser()) {
    try {
      await rawFetchJson("/api/auth/logout", { method: "POST", body: JSON.stringify({}) });
    } catch {
      // Clear local session regardless of connectivity.
    }
  }
  saveSession(null, null);
  emitStatus();
}

export function isLocalOfflineUser() {
  const user = getStoredUser();
  return Boolean(user && user.offline_only === true);
}

export function enterOfflineMode() {
  const localUser = {
    id: "local_device",
    username: "offline",
    display_name: "This Device",
    offline_only: true,
  };
  saveSession(localUser, null);
  markOffline();
  return localUser;
}

// --- Sync & Cache ---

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
  if (isLocalOfflineUser()) {
    markOffline();
    return { synced: false, appliedCount: 0, offline: true };
  }
  if (!getStoredUser() && !getAuthToken()) {
    return { synced: false, appliedCount: 0, offline: false };
  }

  syncInFlight = (async () => {
    const outbox = loadOutbox();
    try {
      if (outbox.length > 0) {
        const result = await rawFetchJson("/api/sync", {
          method: "POST",
          body: JSON.stringify({ operations: outbox }),
        });
        saveSnapshot(result);
        saveOutbox([]);
        markOnline();
        return {
          synced: true,
          appliedCount: result.applied_count || 0,
          idMap: result.id_map || {},
        };
      }

      const fresh = await rawFetchJson("/api/data");
      saveSnapshot(fresh);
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
    saveSnapshot(fresh);
    markOnline();
  } catch (err) {
    if (isNetworkFailure(err)) markOffline();
  }
}

// --- V1 Core: Today, Goals, History ---

export async function loadToday() {
  if (loadOutbox().length > 0) await syncNow();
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
  return {
    date: today,
    active_goals: data.goals.filter((g) => g.status === "active"),
    log: data.daily_logs.find((entry) => entry.date === today) || null,
  };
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
  if (loadOutbox().length > 0) await syncNow();
  if (loadOutbox().length === 0) {
    try {
      const query = status && status !== "all" ? `?status=${encodeURIComponent(status)}` : "";
      const payload = await rawFetchJson(`/api/goals${query}`);
      markOnline();
      if (status === "all") refreshCacheQuietly();
      return payload;
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      markOffline();
    }
  }
  const data = loadSnapshot();
  return {
    today: localTodayIso(),
    goals: !status || status === "all" ? [...data.goals] : data.goals.filter((g) => g.status === status),
  };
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

  const tempId = generateTempId("g");
  const goal = { id: tempId, title, start_date: startDate, deadline, status };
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
  queueOperation({ type: "update_status", payload: { goal_id: goalId, status: normalized } });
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
  queueOperation({ type: "update_deadline", payload: { goal_id: goalId, deadline: normalized } });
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
  queueOperation({ type: "reset_start", payload: { goal_id: goalId, date: today } });
  return { goal, offline: true };
}

function buildHistoryResponse(data, { date = "", goalId = "" } = {}) {
  const goalsById = new Map(data.goals.map((g) => [g.id, g]));
  const sorted = [...data.daily_logs].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const logs = [];
  for (const entry of sorted) {
    if (date && entry.date !== date) continue;
    const attendance = entry.attendance || {};
    if (goalId && !(goalId in attendance)) continue;
    const values = Object.values(attendance);
    const present = values.filter((s) => s === "present").length;
    logs.push({
      date: entry.date || "",
      attendance: { ...attendance },
      attendance_summary: { present, total: values.length, label: `${present}/${values.length} Present` },
      attendance_entries: Object.entries(attendance).map(([gid, status]) => {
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
      }),
      goods: entry.goods || "",
      bads: entry.bads || "",
      notes: entry.notes || "",
    });
  }
  return { logs, goals: [...data.goals] };
}

export async function loadHistory({ date = "", goalId = "" } = {}) {
  if (loadOutbox().length > 0) await syncNow();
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

// --- V2/V3: Notes Tree, Sub-sections, Sources & Attachments ---

export async function loadNotesTree() {
  if (loadOutbox().length === 0) {
    try {
      const payload = await rawFetchJson("/api/notes/tree");
      markOnline();
      return payload;
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      markOffline();
    }
  }
  const data = loadSnapshot();
  const mapSections = (items) =>
    (Array.isArray(items) ? items : []).map((s) => ({
      id: s.id,
      title: s.title,
      children: mapSections(s.children),
    }));
  return {
    tree: data.goals.map((g) => {
      const bucket = data.goal_notes[g.id] || {};
      return {
        goal_id: g.id,
        title: g.title,
        status: g.status || "active",
        sections: mapSections(bucket.sections),
      };
    }),
  };
}

function sectionQuery(sectionId) {
  return sectionId ? `?section_id=${encodeURIComponent(sectionId)}` : "";
}

export async function loadGoalResources(goalId, sectionId = null) {
  if (loadOutbox().length === 0) {
    try {
      const payload = await rawFetchJson(
        `/api/goals/${encodeURIComponent(goalId)}/resources${sectionQuery(sectionId)}`
      );
      markOnline();
      return payload;
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      markOffline();
    }
  }
  const data = loadSnapshot();
  const goal = data.goals.find((g) => g.id === goalId);
  if (!goal) throw new Error(`Goal not found: ${goalId}`);
  const bucket = data.goal_notes[goalId] || { notes: "", sources: [], attachments: [], sections: [] };
  const findSec = (list, targetId) => {
    for (const s of list || []) {
      if (s.id === targetId) return s;
      const found = findSec(s.children, targetId);
      if (found) return found;
    }
    return null;
  };
  const node = sectionId ? findSec(bucket.sections, sectionId) : bucket;
  if (!node) throw new Error(`Sub-section not found: ${sectionId}`);
  return {
    goal,
    section_id: sectionId || null,
    section_title: sectionId ? node.title : null,
    notes: node.notes || "",
    sources: [...(node.sources || [])],
    attachments: [...(node.attachments || [])],
    mind_map: node.mind_map || {
      nodes: [{ id: "n1", parent_id: null, title: sectionId ? node.title : goal.title, note: "", done: false, color: "accent", x: 0, y: 0 }],
    },
    sections: [...(bucket.sections || [])],
  };
}

export async function saveGoalMindMap(goalId, mindMap, sectionId = null) {
  if (loadOutbox().length === 0) {
    try {
      const payload = await rawFetchJson(
        `/api/goals/${encodeURIComponent(goalId)}/mindmap${sectionQuery(sectionId)}`,
        {
          method: "PUT",
          body: JSON.stringify({ mind_map: mindMap, section_id: sectionId }),
        }
      );
      await refreshCacheQuietly();
      return payload;
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      markOffline();
    }
  }
  const data = loadSnapshot();
  if (!data.goal_notes[goalId]) {
    data.goal_notes[goalId] = { notes: "", sources: [], attachments: [], sections: [] };
  }
  const findSec = (list, targetId) => {
    for (const s of list || []) {
      if (s.id === targetId) return s;
      const found = findSec(s.children, targetId);
      if (found) return found;
    }
    return null;
  };
  const target = sectionId ? findSec(data.goal_notes[goalId].sections, sectionId) : data.goal_notes[goalId];
  if (target) target.mind_map = mindMap;
  saveSnapshot(data);
  queueOperation({
    type: "update_goal_mind_map",
    payload: { goal_id: goalId, section_id: sectionId, mind_map: mindMap },
  });
  return { mind_map: mindMap, offline: true };
}

// --- Bucket List ---

export async function loadBucketList(status = "all") {
  if (loadOutbox().length === 0) {
    try {
      const query = status && status !== "all" ? `?status=${encodeURIComponent(status)}` : "";
      const payload = await rawFetchJson(`/api/bucket-list${query}`);
      markOnline();
      return payload;
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      markOffline();
    }
  }
  const data = loadSnapshot();
  const items = data.bucket_list
    .filter((item) => {
      if (status === "todo") return !item.done;
      if (status === "done") return Boolean(item.done);
      return true;
    })
    .map((item) => {
      const subs = (item.mind_map?.nodes || []).filter((n) => n.parent_id !== null);
      return {
        ...item,
        sub_done_count: subs.filter((n) => n.done).length,
        sub_total_count: subs.length,
      };
    });
  return { items };
}

export async function createBucketItem(body) {
  if (loadOutbox().length === 0) {
    try {
      const payload = await rawFetchJson("/api/bucket-list", {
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
  const title = String(body.title || "").trim();
  const item = {
    id: generateTempId("b"),
    title,
    category: String(body.category || "").trim(),
    done: false,
    note: String(body.note || "").trim(),
    created_at: localTodayIso(),
    mind_map: body.mind_map || {
      nodes: [{ id: "n1", parent_id: null, title, note: "", done: false, color: "accent", x: 0, y: 0 }],
    },
    sub_done_count: 0,
    sub_total_count: 0,
  };
  data.bucket_list.push(item);
  saveSnapshot(data);
  queueOperation({ type: "add_bucket_item", payload: { ...item } });
  return { item, offline: true };
}

export async function patchBucketItem(itemId, updates) {
  if (loadOutbox().length === 0) {
    try {
      const payload = await rawFetchJson(`/api/bucket-list/${encodeURIComponent(itemId)}`, {
        method: "PATCH",
        body: JSON.stringify(updates),
      });
      await refreshCacheQuietly();
      return payload;
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      markOffline();
    }
  }
  const data = loadSnapshot();
  const item = data.bucket_list.find((i) => i.id === itemId);
  if (item) Object.assign(item, updates);
  saveSnapshot(data);
  queueOperation({ type: "update_bucket_item", payload: { item_id: itemId, updates } });
  return { item, offline: true };
}

export async function removeBucketItem(itemId) {
  if (loadOutbox().length === 0) {
    try {
      await rawFetchJson(`/api/bucket-list/${encodeURIComponent(itemId)}`, {
        method: "DELETE",
      });
      await refreshCacheQuietly();
      return { ok: true };
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      markOffline();
    }
  }
  const data = loadSnapshot();
  data.bucket_list = data.bucket_list.filter((i) => i.id !== itemId);
  saveSnapshot(data);
  queueOperation({ type: "delete_bucket_item", payload: { item_id: itemId } });
  return { ok: true, offline: true };
}

export async function saveGoalNotes(goalId, notes, sectionId = null) {
  if (loadOutbox().length === 0) {
    try {
      const payload = await rawFetchJson(
        `/api/goals/${encodeURIComponent(goalId)}/notes${sectionQuery(sectionId)}`,
        {
          method: "PUT",
          body: JSON.stringify({ notes, section_id: sectionId }),
        }
      );
      await refreshCacheQuietly();
      return payload;
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      markOffline();
    }
  }
  const data = loadSnapshot();
  if (!data.goal_notes[goalId]) {
    data.goal_notes[goalId] = { notes: "", sources: [], attachments: [], sections: [] };
  }
  const findSec = (list, targetId) => {
    for (const s of list || []) {
      if (s.id === targetId) return s;
      const found = findSec(s.children, targetId);
      if (found) return found;
    }
    return null;
  };
  const target = sectionId ? findSec(data.goal_notes[goalId].sections, sectionId) : data.goal_notes[goalId];
  if (target) target.notes = notes;
  saveSnapshot(data);
  queueOperation({ type: "update_goal_notes", payload: { goal_id: goalId, section_id: sectionId, notes } });
  return { notes, offline: true };
}

export async function createGoalSection(goalId, { title, parentSectionId = null }) {
  if (loadOutbox().length === 0) {
    try {
      const payload = await rawFetchJson(`/api/goals/${encodeURIComponent(goalId)}/sections`, {
        method: "POST",
        body: JSON.stringify({ title, parent_section_id: parentSectionId }),
      });
      await refreshCacheQuietly();
      return payload;
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      markOffline();
    }
  }
  const cleanTitle = String(title || "").trim();
  if (!cleanTitle) throw new Error("Sub-section title is required.");
  const data = loadSnapshot();
  if (!data.goal_notes[goalId]) {
    data.goal_notes[goalId] = { notes: "", sources: [], attachments: [], sections: [] };
  }
  const section = {
    id: generateTempId("sec"),
    title: cleanTitle,
    notes: "",
    sources: [],
    attachments: [],
    children: [],
  };
  const findSec = (list, targetId) => {
    for (const s of list || []) {
      if (s.id === targetId) return s;
      const found = findSec(s.children, targetId);
      if (found) return found;
    }
    return null;
  };
  if (parentSectionId) {
    const parent = findSec(data.goal_notes[goalId].sections, parentSectionId);
    if (parent) {
      if (!Array.isArray(parent.children)) parent.children = [];
      parent.children.push(section);
    }
  } else {
    data.goal_notes[goalId].sections.push(section);
  }
  saveSnapshot(data);
  return { section, offline: true };
}

export async function renameGoalSection(goalId, sectionId, title) {
  if (loadOutbox().length === 0) {
    try {
      const payload = await rawFetchJson(
        `/api/goals/${encodeURIComponent(goalId)}/sections/${encodeURIComponent(sectionId)}`,
        {
          method: "PATCH",
          body: JSON.stringify({ title }),
        }
      );
      await refreshCacheQuietly();
      return payload;
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      markOffline();
    }
  }
  const data = loadSnapshot();
  const findSec = (list, targetId) => {
    for (const s of list || []) {
      if (s.id === targetId) return s;
      const found = findSec(s.children, targetId);
      if (found) return found;
    }
    return null;
  };
  const node = data.goal_notes[goalId] ? findSec(data.goal_notes[goalId].sections, sectionId) : null;
  if (node) {
    node.title = String(title || "").trim() || node.title;
    saveSnapshot(data);
  }
  return { section: node, offline: true };
}

export async function removeGoalSection(goalId, sectionId) {
  if (loadOutbox().length === 0) {
    try {
      await rawFetchJson(
        `/api/goals/${encodeURIComponent(goalId)}/sections/${encodeURIComponent(sectionId)}`,
        { method: "DELETE" }
      );
      await refreshCacheQuietly();
      return { ok: true };
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      markOffline();
    }
  }
  const data = loadSnapshot();
  const prune = (list) =>
    (Array.isArray(list) ? list : [])
      .filter((s) => s.id !== sectionId)
      .map((s) => ({ ...s, children: prune(s.children) }));
  if (data.goal_notes[goalId]) {
    data.goal_notes[goalId].sections = prune(data.goal_notes[goalId].sections);
    saveSnapshot(data);
  }
  return { ok: true, offline: true };
}

export async function createGoalSource(goalId, body, sectionId = null) {
  if (loadOutbox().length === 0) {
    try {
      const payload = await rawFetchJson(
        `/api/goals/${encodeURIComponent(goalId)}/sources${sectionQuery(sectionId)}`,
        {
          method: "POST",
          body: JSON.stringify({ ...body, section_id: sectionId }),
        }
      );
      await refreshCacheQuietly();
      return payload;
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      markOffline();
    }
  }
  const data = loadSnapshot();
  if (!data.goal_notes[goalId]) {
    data.goal_notes[goalId] = { notes: "", sources: [], attachments: [], sections: [] };
  }
  const source = {
    id: generateTempId("s"),
    title: String(body.title || "").trim(),
    url: String(body.url || "").trim(),
    source_type: body.source_type || "other",
    notes: String(body.notes || "").trim(),
    created_at: localTodayIso(),
  };
  const findSec = (list, targetId) => {
    for (const s of list || []) {
      if (s.id === targetId) return s;
      const found = findSec(s.children, targetId);
      if (found) return found;
    }
    return null;
  };
  const target = sectionId ? findSec(data.goal_notes[goalId].sections, sectionId) : data.goal_notes[goalId];
  if (target) {
    if (!Array.isArray(target.sources)) target.sources = [];
    target.sources.push(source);
  }
  saveSnapshot(data);
  queueOperation({ type: "add_source", payload: { goal_id: goalId, section_id: sectionId, ...source } });
  return { source, offline: true };
}

export async function removeGoalSource(goalId, sourceId, sectionId = null) {
  if (loadOutbox().length === 0) {
    try {
      await rawFetchJson(
        `/api/goals/${encodeURIComponent(goalId)}/sources/${encodeURIComponent(sourceId)}${sectionQuery(sectionId)}`,
        { method: "DELETE" }
      );
      await refreshCacheQuietly();
      return { ok: true };
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      markOffline();
    }
  }
  const data = loadSnapshot();
  const findSec = (list, targetId) => {
    for (const s of list || []) {
      if (s.id === targetId) return s;
      const found = findSec(s.children, targetId);
      if (found) return found;
    }
    return null;
  };
  const bucket = data.goal_notes[goalId];
  const target = bucket ? (sectionId ? findSec(bucket.sections, sectionId) : bucket) : null;
  if (target && Array.isArray(target.sources)) {
    target.sources = target.sources.filter((s) => s.id !== sourceId);
    saveSnapshot(data);
  }
  queueOperation({ type: "delete_source", payload: { goal_id: goalId, section_id: sectionId, source_id: sourceId } });
  return { ok: true, offline: true };
}

export async function uploadGoalAttachment(goalId, file, sectionId = null) {
  const token = getAuthToken();
  const response = await fetch(
    apiUrl(`/api/goals/${encodeURIComponent(goalId)}/attachments${sectionQuery(sectionId)}`),
    {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": file.type || "application/octet-stream",
        "X-Filename": encodeURIComponent(file.name || "file"),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: file,
    }
  );
  let payload = {};
  try {
    payload = await response.json();
  } catch {
    payload = {};
  }
  if (!response.ok) {
    throw new HttpApiError(payload.error || `Upload failed (${response.status})`, response.status);
  }
  await refreshCacheQuietly();
  return payload;
}

export async function removeGoalAttachment(goalId, attachmentId, sectionId = null) {
  await rawFetchJson(
    `/api/goals/${encodeURIComponent(goalId)}/attachments/${encodeURIComponent(attachmentId)}${sectionQuery(sectionId)}`,
    { method: "DELETE" }
  );
  await refreshCacheQuietly();
  return { ok: true };
}

export async function fetchAttachmentBlob(attachmentId, { download = false } = {}) {
  const token = getAuthToken();
  const query = download ? "?download=1" : "";
  const response = await fetch(apiUrl(`/api/files/${encodeURIComponent(attachmentId)}${query}`), {
    credentials: "include",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    throw new HttpApiError(`Could not open file (${response.status})`, response.status);
  }
  return response.blob();
}

// --- V2: Daily Reminders & Schedules ---

export async function loadSchedules() {
  if (loadOutbox().length === 0) {
    try {
      const payload = await rawFetchJson("/api/schedules");
      markOnline();
      return payload;
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      markOffline();
    }
  }
  const data = loadSnapshot();
  const goalsById = new Map(data.goals.map((g) => [g.id, g.title]));
  const schedules = [...data.schedules]
    .sort((a, b) => (a.time || "").localeCompare(b.time || ""))
    .map((s) => ({ ...s, goal_title: s.goal_id ? goalsById.get(s.goal_id) || null : null }));
  return { schedules, goals: [...data.goals] };
}

export async function createSchedule(body) {
  if (loadOutbox().length === 0) {
    try {
      const payload = await rawFetchJson("/api/schedules", {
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
  const schedule = {
    id: generateTempId("sch"),
    title: String(body.title || "").trim(),
    goal_id: body.goal_id || null,
    time: body.time,
    days: body.days || [],
    reminder_enabled: body.reminder_enabled !== false,
    notes: String(body.notes || "").trim(),
  };
  data.schedules.push(schedule);
  saveSnapshot(data);
  queueOperation({ type: "add_schedule", payload: { ...body } });
  return { schedule, offline: true };
}

export async function patchSchedule(scheduleId, updates) {
  if (loadOutbox().length === 0) {
    try {
      const payload = await rawFetchJson(`/api/schedules/${encodeURIComponent(scheduleId)}`, {
        method: "PATCH",
        body: JSON.stringify(updates),
      });
      await refreshCacheQuietly();
      return payload;
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      markOffline();
    }
  }
  const data = loadSnapshot();
  const item = data.schedules.find((s) => s.id === scheduleId);
  if (item) Object.assign(item, updates);
  saveSnapshot(data);
  queueOperation({ type: "update_schedule", payload: { schedule_id: scheduleId, updates } });
  return { schedule: item, offline: true };
}

export async function removeSchedule(scheduleId) {
  if (loadOutbox().length === 0) {
    try {
      await rawFetchJson(`/api/schedules/${encodeURIComponent(scheduleId)}`, {
        method: "DELETE",
      });
      await refreshCacheQuietly();
      return { ok: true };
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      markOffline();
    }
  }
  const data = loadSnapshot();
  data.schedules = data.schedules.filter((s) => s.id !== scheduleId);
  saveSnapshot(data);
  queueOperation({ type: "delete_schedule", payload: { schedule_id: scheduleId } });
  return { ok: true, offline: true };
}

export async function downloadSchedulesIcs() {
  const token = getAuthToken();
  const response = await fetch(apiUrl("/api/schedules/export.ics"), {
    credentials: "include",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    throw new Error("Could not export calendar file.");
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "delta_schedule.ics";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// --- V2: Time Tracking ---

export async function loadTimeLogs({ goalId = "", date = "" } = {}) {
  if (loadOutbox().length === 0) {
    try {
      const params = new URLSearchParams();
      if (goalId) params.set("goal_id", goalId);
      if (date) params.set("date", date);
      const q = params.toString();
      const payload = await rawFetchJson(`/api/time${q ? `?${q}` : ""}`);
      markOnline();
      return payload;
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      markOffline();
    }
  }
  const data = loadSnapshot();
  const goalsById = new Map(data.goals.map((g) => [g.id, g.title]));
  const today = localTodayIso();
  const monthPrefix = today.slice(0, 7);
  const now = new Date(`${today}T00:00:00`);
  const dayOffset = (now.getDay() + 6) % 7;
  const weekStart = new Date(now);
  weekStart.setDate(now.getDate() - dayOffset);
  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekStart.getDate() + 6);

  let daily = 0, weekly = 0, monthly = 0, overall = 0;
  const byGoal = new Map();
  const entries = [];

  for (const entry of [...data.time_logs].sort((a, b) => (b.date || "").localeCompare(a.date || ""))) {
    if (goalId && entry.goal_id !== goalId) continue;
    const mins = Number(entry.duration_minutes) || 0;
    const d = new Date(`${entry.date}T00:00:00`);
    const bucket = byGoal.get(entry.goal_id) || { daily: 0, weekly: 0, monthly: 0, overall: 0 };
    overall += mins; bucket.overall += mins;
    if (entry.date === today) { daily += mins; bucket.daily += mins; }
    if (d >= weekStart && d <= weekEnd) { weekly += mins; bucket.weekly += mins; }
    if ((entry.date || "").startsWith(monthPrefix)) { monthly += mins; bucket.monthly += mins; }
    byGoal.set(entry.goal_id, bucket);

    if (!date || entry.date === date) {
      entries.push({
        ...entry,
        goal_title: goalsById.get(entry.goal_id) || entry.goal_id,
        duration_label: formatDuration(mins),
      });
    }
  }

  return {
    summary: {
      today,
      month: monthPrefix,
      totals: {
        daily_minutes: daily, daily_label: formatDuration(daily),
        weekly_minutes: weekly, weekly_label: formatDuration(weekly),
        monthly_minutes: monthly, monthly_label: formatDuration(monthly),
        overall_minutes: overall, overall_label: formatDuration(overall),
      },
      by_goal: [...byGoal.entries()].map(([gid, t]) => ({
        goal_id: gid,
        goal_title: goalsById.get(gid) || gid,
        daily_minutes: t.daily, daily_label: formatDuration(t.daily),
        weekly_minutes: t.weekly, weekly_label: formatDuration(t.weekly),
        monthly_minutes: t.monthly, monthly_label: formatDuration(t.monthly),
        overall_minutes: t.overall, overall_label: formatDuration(t.overall),
      })),
    },
    entries,
    goals: [...data.goals],
  };
}

export async function createTimeLog(body) {
  if (loadOutbox().length === 0) {
    try {
      const payload = await rawFetchJson("/api/time", {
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
  const entry = {
    id: generateTempId("t"),
    goal_id: body.goal_id,
    date: body.date || localTodayIso(),
    duration_minutes: Math.round(Number(body.duration_minutes)),
    note: String(body.note || "").trim(),
    created_at: new Date().toISOString(),
  };
  data.time_logs.push(entry);
  saveSnapshot(data);
  queueOperation({ type: "add_time_log", payload: { ...body } });
  return { entry, offline: true };
}

export async function removeTimeLog(timeLogId) {
  if (loadOutbox().length === 0) {
    try {
      await rawFetchJson(`/api/time/${encodeURIComponent(timeLogId)}`, {
        method: "DELETE",
      });
      await refreshCacheQuietly();
      return { ok: true };
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      markOffline();
    }
  }
  const data = loadSnapshot();
  data.time_logs = data.time_logs.filter((t) => t.id !== timeLogId);
  saveSnapshot(data);
  queueOperation({ type: "delete_time_log", payload: { time_log_id: timeLogId } });
  return { ok: true, offline: true };
}

// --- V2: Reports (online + local offline fallback) ---

function isoFromDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function buildLocalPeriodReport(data, period, startDate, endDate, label, prevRef, nextRef) {
  const goalsById = new Map(data.goals.map((g) => [g.id, g]));
  const logsByDate = new Map(data.daily_logs.map((l) => [l.date, l]));
  const timeByDate = new Map();
  const timeByGoal = new Map();
  const startIso = isoFromDate(startDate);
  const endIso = isoFromDate(endDate);

  for (const t of data.time_logs) {
    if (!t.date || t.date < startIso || t.date > endIso) continue;
    const mins = Number(t.duration_minutes) || 0;
    timeByDate.set(t.date, (timeByDate.get(t.date) || 0) + mins);
    timeByGoal.set(t.goal_id, (timeByGoal.get(t.goal_id) || 0) + mins);
  }

  const weekdayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const daily = [];
  const goalStats = new Map();
  let totalPresent = 0;
  let totalMissed = 0;
  let totalMinutes = 0;
  let activeDays = 0;

  const cur = new Date(startDate);
  while (cur <= endDate) {
    const iso = isoFromDate(cur);
    const log = logsByDate.get(iso);
    const att = (log && log.attendance) || {};
    let p = 0;
    let m = 0;
    for (const [gid, st] of Object.entries(att)) {
      const bucket = goalStats.get(gid) || { present: 0, missed: 0 };
      if (st === "present") { p += 1; bucket.present += 1; }
      else if (st === "missed") { m += 1; bucket.missed += 1; }
      goalStats.set(gid, bucket);
    }
    const mins = timeByDate.get(iso) || 0;
    if (log || mins > 0) activeDays += 1;
    totalPresent += p;
    totalMissed += m;
    totalMinutes += mins;

    const total = p + m;
    daily.push({
      date: iso,
      label: period === "weekly" ? `${weekdayNames[cur.getDay()]} ${String(cur.getDate()).padStart(2, "0")}` : String(cur.getDate()),
      present: p,
      missed: m,
      total,
      attendance_rate: total > 0 ? Math.round((p / total) * 100) : 0,
      minutes: mins,
      duration_label: formatDuration(mins),
    });
    cur.setDate(cur.getDate() + 1);
  }

  const allGids = new Set([...goalStats.keys(), ...timeByGoal.keys()]);
  const byGoal = [...allGids].map((gid) => {
    const st = goalStats.get(gid) || { present: 0, missed: 0 };
    const total = st.present + st.missed;
    const mins = timeByGoal.get(gid) || 0;
    const g = goalsById.get(gid);
    return {
      goal_id: gid,
      goal_title: g ? g.title : gid,
      present: st.present,
      missed: st.missed,
      total,
      attendance_rate: total > 0 ? Math.round((st.present / total) * 100) : 0,
      minutes: mins,
      duration_label: formatDuration(mins),
    };
  }).sort((a, b) => b.attendance_rate - a.attendance_rate || b.minutes - a.minutes);

  const totalChecks = totalPresent + totalMissed;
  return {
    period,
    label,
    start_date: startIso,
    end_date: endIso,
    prev_ref: prevRef,
    next_ref: nextRef,
    summary: {
      present: totalPresent,
      missed: totalMissed,
      total_checks: totalChecks,
      attendance_rate: totalChecks > 0 ? Math.round((totalPresent / totalChecks) * 100) : 0,
      total_minutes: totalMinutes,
      total_duration_label: formatDuration(totalMinutes),
      active_days: activeDays,
      total_days: daily.length,
    },
    daily,
    by_goal: byGoal,
  };
}

export async function loadWeeklyReport(refDate = "") {
  try {
    const query = refDate ? `?date=${encodeURIComponent(refDate)}` : "";
    const payload = await rawFetchJson(`/api/reports/weekly${query}`);
    markOnline();
    return payload;
  } catch (err) {
    if (!isNetworkFailure(err)) throw err;
    markOffline();
  }
  const ref = new Date(`${refDate || localTodayIso()}T00:00:00`);
  const start = new Date(ref);
  start.setDate(ref.getDate() - ((ref.getDay() + 6) % 7));
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  const prev = new Date(start);
  prev.setDate(start.getDate() - 7);
  const next = new Date(start);
  next.setDate(start.getDate() + 7);
  const label = `${start.toLocaleDateString(undefined, { month: "short", day: "numeric" })} – ${end.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`;
  return buildLocalPeriodReport(loadSnapshot(), "weekly", start, end, label, isoFromDate(prev), isoFromDate(next));
}

export async function loadMonthlyReport(month = "") {
  try {
    const query = month ? `?month=${encodeURIComponent(month)}` : "";
    const payload = await rawFetchJson(`/api/reports/monthly${query}`);
    markOnline();
    return payload;
  } catch (err) {
    if (!isNetworkFailure(err)) throw err;
    markOffline();
  }
  const target = month || localTodayIso().slice(0, 7);
  const [y, m] = target.split("-").map(Number);
  const start = new Date(y, m - 1, 1);
  const end = new Date(y, m, 0);
  const prevY = m === 1 ? y - 1 : y;
  const prevM = m === 1 ? 12 : m - 1;
  const nextY = m === 12 ? y + 1 : y;
  const nextM = m === 12 ? 1 : m + 1;
  const label = start.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  return buildLocalPeriodReport(
    loadSnapshot(),
    "monthly",
    start,
    end,
    label,
    `${prevY}-${String(prevM).padStart(2, "0")}`,
    `${nextY}-${String(nextM).padStart(2, "0")}`
  );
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
