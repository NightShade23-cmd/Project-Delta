/**
 * Lightweight in-app & browser Notification reminder scheduler for Delta V2.
 */

import { fetchSchedules, localTodayIso } from "./api.js";

const FIRED_KEY = "delta_v2_fired_reminders";
const JS_DAY_MAP = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

let timerId = null;
let cachedSchedules = [];
let onReminderCallback = null;

function readFired() {
  try {
    return JSON.parse(localStorage.getItem(FIRED_KEY) || "{}");
  } catch {
    return {};
  }
}

function saveFired(map) {
  // Keep only today's keys so storage stays tiny.
  const today = localTodayIso();
  const pruned = {};
  for (const [key, val] of Object.entries(map)) {
    if (key.includes(today)) pruned[key] = val;
  }
  localStorage.setItem(FIRED_KEY, JSON.stringify(pruned));
}

function currentHHMM() {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

function fireNotification(item) {
  const title = `Delta Reminder: ${item.title}`;
  const body = item.notes || (item.goal_title ? `Time for ${item.goal_title}` : "Scheduled check-in");

  if (typeof onReminderCallback === "function") {
    onReminderCallback(`${title} — ${body}`);
  }

  if ("Notification" in window && Notification.permission === "granted") {
    try {
      new Notification(title, { body, icon: "/icons/icon-192.png" });
    } catch {
      // Fallback banner already shown above.
    }
  }
}

function checkDueReminders() {
  const today = localTodayIso();
  const weekday = JS_DAY_MAP[new Date().getDay()];
  const hhmm = currentHHMM();
  const fired = readFired();
  let changed = false;

  for (const item of cachedSchedules) {
    if (!item.reminder_enabled) continue;
    if (!Array.isArray(item.days) || !item.days.includes(weekday)) continue;
    if (item.time !== hhmm) continue;

    const slotKey = `${item.id}|${today}|${hhmm}`;
    if (fired[slotKey]) continue;

    fired[slotKey] = true;
    changed = true;
    fireNotification(item);
  }

  if (changed) saveFired(fired);
}

export async function refreshReminderSchedules() {
  try {
    const data = await fetchSchedules();
    cachedSchedules = Array.isArray(data.schedules) ? data.schedules : [];
    checkDueReminders();
  } catch {
    // Keep existing cached schedules when offline/unauthenticated.
  }
}

export function startReminderEngine(onReminder) {
  onReminderCallback = onReminder;
  if (timerId !== null) clearInterval(timerId);
  refreshReminderSchedules();
  timerId = setInterval(checkDueReminders, 30_000);
}

export function stopReminderEngine() {
  if (timerId !== null) {
    clearInterval(timerId);
    timerId = null;
  }
  cachedSchedules = [];
}

export async function requestNotificationPermission() {
  if (!("Notification" in window)) {
    return "unsupported";
  }
  if (Notification.permission === "granted") return "granted";
  return Notification.requestPermission();
}
