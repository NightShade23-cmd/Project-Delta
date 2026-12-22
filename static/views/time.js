/**
 * Time Recording view — live timer + manual entries + Daily/Weekly/Monthly/Overall totals.
 */

import {
  createTimeLog,
  deleteTimeLog,
  fetchTimeLogs,
  localTodayIso,
} from "../core/api.js";
import { el } from "../helpers/dom.js";

const TIMER_KEY = "delta_v2_active_timer";

function readTimer() {
  try {
    return JSON.parse(localStorage.getItem(TIMER_KEY) || "null");
  } catch {
    return null;
  }
}

function saveTimer(state) {
  if (state) {
    localStorage.setItem(TIMER_KEY, JSON.stringify(state));
  } else {
    localStorage.removeItem(TIMER_KEY);
  }
}

function formatClock(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export async function renderTimeView(root, { showBanner, navigateTo }) {
  root.replaceChildren(el("div", { className: "card", textContent: "Loading time tracker..." }));

  let filterGoalId = "";
  let intervalId = null;

  const data = await fetchTimeLogs();
  const { goals } = data;

  if (goals.length === 0) {
    root.replaceChildren(
      el("section", { className: "card" }, [
        el("h2", { className: "section-title", textContent: "Time Recording" }),
        el("div", { className: "empty-state", style: "margin-top: 12px;" }, [
          el("p", { textContent: "Add a goal or skill first to start tracking your time." }),
          el("button", {
            type: "button",
            className: "btn btn-sm",
            textContent: "Go to Goals",
            onClick: () => navigateTo("goals"),
          }),
        ]),
      ])
    );
    return;
  }

  // Live Timer Card
  const timerGoalSelect = el("select", { id: "timer-goal" });
  for (const g of goals) {
    timerGoalSelect.appendChild(el("option", { value: g.id, textContent: g.title }));
  }
  const timerNoteInput = el("input", {
    type: "text",
    id: "timer-note",
    placeholder: "What are you practicing? (optional)",
  });
  const clockDisplay = el("div", { className: "timer-clock", textContent: "00:00:00" });
  const startBtn = el("button", { type: "button", className: "btn btn-primary", textContent: "Start Timer" });
  const stopSaveBtn = el("button", { type: "button", className: "btn", textContent: "Stop & Save" });
  const discardBtn = el("button", { type: "button", className: "btn btn-sm", textContent: "Reset" });

  const syncTimerUI = () => {
    const state = readTimer();
    if (state && state.startedAt) {
      const elapsed = (Date.now() - state.startedAt) / 1000;
      clockDisplay.textContent = formatClock(elapsed);
      timerGoalSelect.value = state.goalId || goals[0].id;
      timerGoalSelect.disabled = true;
      startBtn.disabled = true;
      stopSaveBtn.disabled = false;
      discardBtn.disabled = false;
    } else {
      clockDisplay.textContent = "00:00:00";
      timerGoalSelect.disabled = false;
      startBtn.disabled = false;
      stopSaveBtn.disabled = true;
      discardBtn.disabled = true;
    }
  };

  startBtn.addEventListener("click", () => {
    saveTimer({
      goalId: timerGoalSelect.value,
      note: timerNoteInput.value.trim(),
      startedAt: Date.now(),
    });
    syncTimerUI();
  });

  discardBtn.addEventListener("click", () => {
    saveTimer(null);
    syncTimerUI();
  });

  stopSaveBtn.addEventListener("click", async () => {
    const state = readTimer();
    if (!state) return;
    const elapsedMinutes = Math.max(1, Math.round((Date.now() - state.startedAt) / 60_000));
    stopSaveBtn.disabled = true;
    try {
      await createTimeLog({
        goal_id: state.goalId,
        duration_minutes: elapsedMinutes,
        date: localTodayIso(),
        note: timerNoteInput.value.trim() || state.note || "",
      });
      saveTimer(null);
      timerNoteInput.value = "";
      showBanner(`Logged ${elapsedMinutes}m session.`, "success");
      syncTimerUI();
      await refreshSummaryAndEntries();
    } catch (err) {
      showBanner(err.message, "error");
      stopSaveBtn.disabled = false;
    }
  });

  const existingTimer = readTimer();
  if (existingTimer && existingTimer.note) {
    timerNoteInput.value = existingTimer.note;
  }
  syncTimerUI();
  intervalId = setInterval(() => {
    if (!document.body.contains(clockDisplay)) {
      clearInterval(intervalId);
      return;
    }
    syncTimerUI();
  }, 1000);

  const timerCard = el("section", { className: "card" }, [
    el("div", { className: "section-header" }, [
      el("div", {}, [
        el("h2", { className: "section-title", textContent: "Live Session Timer" }),
        el("span", { className: "section-meta", textContent: "Tracks elapsed time even when switching tabs." }),
      ]),
      clockDisplay,
    ]),
    el("div", { className: "form-grid" }, [
      el("div", { className: "field" }, [
        el("label", { className: "field-label", for: "timer-goal", textContent: "Goal / Skill" }),
        timerGoalSelect,
      ]),
      el("div", { className: "field" }, [
        el("label", { className: "field-label", for: "timer-note", textContent: "Session Note" }),
        timerNoteInput,
      ]),
    ]),
    el("div", { className: "actions-row" }, [discardBtn, stopSaveBtn, startBtn]),
  ]);

  // Manual entry card
  const manualGoal = el("select", { id: "time-manual-goal" });
  for (const g of goals) manualGoal.appendChild(el("option", { value: g.id, textContent: g.title }));
  const manualDate = el("input", { type: "date", id: "time-manual-date", required: true });
  manualDate.value = localTodayIso();
  const manualMinutes = el("input", {
    type: "number",
    id: "time-manual-minutes",
    min: "1",
    max: "1440",
    placeholder: "Minutes",
    required: true,
  });
  const manualNote = el("input", {
    type: "text",
    id: "time-manual-note",
    placeholder: "Optional session note",
  });
  const manualSubmit = el("button", { type: "submit", className: "btn btn-primary", textContent: "Add Time Log" });

  const manualCard = el("section", { className: "card" }, [
    el("h3", { className: "section-title", style: "margin-bottom: 12px;", textContent: "Log Time Manually" }),
    el(
      "form",
      {
        onSubmit: async (event) => {
          event.preventDefault();
          manualSubmit.disabled = true;
          try {
            await createTimeLog({
              goal_id: manualGoal.value,
              date: manualDate.value,
              duration_minutes: Number(manualMinutes.value),
              note: manualNote.value,
            });
            manualMinutes.value = "";
            manualNote.value = "";
            showBanner("Time entry added.", "success");
            await refreshSummaryAndEntries();
          } catch (err) {
            showBanner(err.message, "error");
          } finally {
            manualSubmit.disabled = false;
          }
        },
      },
      [
        el("div", { className: "form-grid" }, [
          el("div", { className: "field" }, [
            el("label", { className: "field-label", for: "time-manual-goal", textContent: "Goal / Skill" }),
            manualGoal,
          ]),
          el("div", { className: "field" }, [
            el("label", { className: "field-label", for: "time-manual-date", textContent: "Date" }),
            manualDate,
          ]),
          el("div", { className: "field" }, [
            el("label", { className: "field-label", for: "time-manual-minutes", textContent: "Minutes" }),
            manualMinutes,
          ]),
          el("div", { className: "field" }, [
            el("label", { className: "field-label", for: "time-manual-note", textContent: "Note (optional)" }),
            manualNote,
          ]),
        ]),
        el("div", { className: "actions-row" }, [manualSubmit]),
      ]
    ),
  ]);

  // Summary + Breakdown + Recent Logs
  const summarySection = el("div", { className: "view-root" });

  const filterSelect = el("select", { id: "time-filter-goal" }, [
    el("option", { value: "", textContent: "All goals" }),
    ...goals.map((g) => el("option", { value: g.id, textContent: g.title })),
  ]);
  filterSelect.addEventListener("change", () => {
    filterGoalId = filterSelect.value;
    refreshSummaryAndEntries().catch((err) => showBanner(err.message, "error"));
  });

  const refreshSummaryAndEntries = async () => {
    const latest = await fetchTimeLogs({ goalId: filterGoalId });
    const t = latest.summary.totals;

    const kpiGrid = el("div", { className: "kpi-grid" }, [
      el("div", { className: "kpi-card" }, [
        el("span", { className: "kpi-label", textContent: "Daily (Today)" }),
        el("span", { className: "kpi-value", textContent: t.daily_label }),
      ]),
      el("div", { className: "kpi-card" }, [
        el("span", { className: "kpi-label", textContent: "Weekly (Mon–Sun)" }),
        el("span", { className: "kpi-value", textContent: t.weekly_label }),
      ]),
      el("div", { className: "kpi-card" }, [
        el("span", { className: "kpi-label", textContent: "Monthly" }),
        el("span", { className: "kpi-value", textContent: t.monthly_label }),
      ]),
      el("div", { className: "kpi-card" }, [
        el("span", { className: "kpi-label", textContent: "Overall" }),
        el("span", { className: "kpi-value", textContent: t.overall_label }),
      ]),
    ]);

    const breakdownCard = el("section", { className: "card" }, [
      el("div", { className: "section-header" }, [
        el("h3", { className: "section-title", textContent: "Time Summary" }),
        el("label", { className: "inline-control" }, ["Filter:", filterSelect]),
      ]),
      kpiGrid,
      latest.summary.by_goal.length > 0
        ? el("div", { className: "table-wrap", style: "margin-top: 14px;" }, [
            el("table", { className: "data-table" }, [
              el("thead", {}, [
                el("tr", {}, [
                  el("th", { textContent: "Goal / Skill" }),
                  el("th", { textContent: "Daily" }),
                  el("th", { textContent: "Weekly" }),
                  el("th", { textContent: "Monthly" }),
                  el("th", { textContent: "Overall" }),
                ]),
              ]),
              el(
                "tbody",
                {},
                latest.summary.by_goal.map((row) =>
                  el("tr", {}, [
                    el("td", { textContent: row.goal_title }),
                    el("td", { textContent: row.daily_label }),
                    el("td", { textContent: row.weekly_label }),
                    el("td", { textContent: row.monthly_label }),
                    el("td", { textContent: row.overall_label }),
                  ])
                )
              ),
            ]),
          ])
        : null,
    ]);

    const entriesList = el("div", { className: "goal-list" });
    if (latest.entries.length === 0) {
      entriesList.appendChild(
        el("div", { className: "empty-state" }, [
          el("p", { textContent: "No time entries recorded yet." }),
        ])
      );
    } else {
      for (const entry of latest.entries) {
        entriesList.appendChild(
          el("article", { className: "goal-card" }, [
            el("div", { className: "goal-top" }, [
              el("div", { className: "goal-heading" }, [
                el("span", { className: "goal-title", textContent: entry.goal_title }),
                el("span", { className: "badge badge-active", textContent: entry.duration_label }),
                el("span", { className: "date-pill", textContent: entry.date }),
              ]),
              el("button", {
                type: "button",
                className: "btn btn-sm",
                textContent: "Delete",
                onClick: async () => {
                  try {
                    await deleteTimeLog(entry.id);
                    showBanner("Deleted time entry.", "success");
                    await refreshSummaryAndEntries();
                  } catch (err) {
                    showBanner(err.message, "error");
                  }
                },
              }),
            ]),
            entry.note ? el("p", { className: "reflection-text", textContent: entry.note }) : null,
          ])
        );
      }
    }

    const entriesCard = el("section", { className: "card" }, [
      el("h3", { className: "section-title", style: "margin-bottom: 12px;", textContent: "Recent Time Entries" }),
      entriesList,
    ]);

    summarySection.replaceChildren(breakdownCard, entriesCard);
  };

  root.replaceChildren(timerCard, manualCard, summarySection);
  await refreshSummaryAndEntries();
}
