/**
 * API facade for Delta V1 views.
 *
 * Delegates to `offline_store.js` so every view works identically online
 * (live PC `delta_data.json`) and offline (cached snapshot + sync queue).
 */

export {
  exportSnapshotJson,
  getServerBaseUrl,
  getSyncStatus,
  isStandaloneMobileApp,
  loadGoals as fetchGoals,
  loadHistory as fetchHistory,
  loadToday as fetchToday,
  patchGoalDeadline as updateGoalDeadline,
  patchGoalStatus as updateGoalStatus,
  postGoalResetStart as resetGoalStart,
  setServerBaseUrl,
  submitNewGoal as createGoal,
  submitTodayLog as saveTodayLog,
  subscribeSyncStatus,
  syncNow,
} from "./offline_store.js";
