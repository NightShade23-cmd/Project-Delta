/**
 * Daily Schedule & Reminders view with browser notifications and .ics export.
 */

import {
  createSchedule,
  deleteSchedule,
  downloadSchedulesIcs,
  fetchSchedules,
  updateSchedule,
} from "../core/api.js";
import { capitalize, el } from "../helpers/dom.js";
import { refreshReminderSchedules, requestNotificationPermission } from "../core/reminders.js";

const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

export async function renderScheduleView(root, { showBanner }) {
  root.replaceChildren(el("div", { className: "card", textContent: "Loading schedule..." }));

  const loadAndRender = async () => {
    const data = await fetchSchedules();
    const { schedules, goals } = data;

    const notifPermission = "Notification" in window ? Notification.permission : "unsupported";
    const enableNotifBtn = el("button", {
      type: "button",
      className: "btn btn-sm",
      textContent:
        notifPermission === "granted"
          ? "Notifications On"
          : notifPermission === "unsupported"
          ? "In-app Reminders Only"
          : "Enable Notifications",
      disabled: notifPermission === "granted" || notifPermission === "unsupported",
      onClick: async () => {
        const result = await requestNotificationPermission();
        if (result === "granted") {
          showBanner("Desktop/browser notifications enabled for scheduled reminders.", "success");
        } else {
          showBanner("Notifications blocked — in-app reminder banners will still appear.", "info");
        }
        await loadAndRender();
      },
    });

    const exportIcsBtn = el("button", {
      type: "button",
      className: "btn btn-sm",
      textContent: "Export .ics Calendar",
      onClick: async () => {
        try {
          await downloadSchedulesIcs();
          showBanner("Downloaded delta_schedule.ics — import into your phone or PC calendar for native alarms.", "success");
        } catch (err) {
          showBanner(err.message, "error");
        }
      },
    });

    // Add Schedule Form
    const titleInput = el("input", {
      type: "text",
      id: "sch-title",
      placeholder: "Reminder title",
      required: true,
    });
    const timeInput = el("input", {
      type: "time",
      id: "sch-time",
      required: true,
    });
    timeInput.value = "19:00";

    const goalSelect = el("select", { id: "sch-goal" }, [
      el("option", { value: "", textContent: "General (no specific goal)" }),
      ...goals.map((g) => el("option", { value: g.id, textContent: g.title })),
    ]);

    const notesInput = el("input", {
      type: "text",
      id: "sch-notes",
      placeholder: "Optional reminder note",
    });

    const selectedDays = new Set(DAYS);
    const dayChips = el("div", { className: "status-pills", role: "group", "aria-label": "Repeat days" });
    for (const day of DAYS) {
      const chip = el("button", {
        type: "button",
        className: "filter-pill is-active",
        textContent: capitalize(day),
        onClick: () => {
          if (selectedDays.has(day)) {
            selectedDays.delete(day);
            chip.classList.remove("is-active");
          } else {
            selectedDays.add(day);
            chip.classList.add("is-active");
          }
        },
      });
      dayChips.appendChild(chip);
    }

    const addBtn = el("button", { type: "submit", className: "btn btn-primary", textContent: "Add Reminder" });

    const formCard = el("section", { className: "card" }, [
      el("div", { className: "section-header" }, [
        el("div", {}, [
          el("h2", { className: "section-title", textContent: "Daily Reminders & Schedule" }),
          el("span", {
            className: "section-meta",
            textContent: "Alerts trigger while Delta is open. Export .ics for phone/OS calendar alarms.",
          }),
        ]),
        el("div", { className: "header-actions" }, [enableNotifBtn, exportIcsBtn]),
      ]),
      el(
        "form",
        {
          onSubmit: async (event) => {
            event.preventDefault();
            if (selectedDays.size === 0) {
              showBanner("Select at least one day of the week.", "error");
              return;
            }
            addBtn.disabled = true;
            try {
              await createSchedule({
                title: titleInput.value,
                time: timeInput.value,
                days: [...selectedDays],
                goal_id: goalSelect.value || null,
                reminder_enabled: true,
                notes: notesInput.value,
              });
              showBanner("Reminder added to schedule.", "success");
              await refreshReminderSchedules();
              await loadAndRender();
            } catch (err) {
              showBanner(err.message, "error");
              addBtn.disabled = false;
            }
          },
        },
        [
          el("div", { className: "form-grid" }, [
            el("div", { className: "field" }, [
              el("label", { className: "field-label", for: "sch-title", textContent: "Title (required)" }),
              titleInput,
            ]),
            el("div", { className: "field" }, [
              el("label", { className: "field-label", for: "sch-time", textContent: "Time" }),
              timeInput,
            ]),
            el("div", { className: "field" }, [
              el("label", { className: "field-label", for: "sch-goal", textContent: "Linked Goal" }),
              goalSelect,
            ]),
            el("div", { className: "field" }, [
              el("label", { className: "field-label", for: "sch-notes", textContent: "Note (optional)" }),
              notesInput,
            ]),
          ]),
          el("div", { className: "field", style: "margin-top: 12px;" }, [
            el("span", { className: "field-label", textContent: "Days" }),
            dayChips,
          ]),
          el("div", { className: "actions-row" }, [addBtn]),
        ]
      ),
    ]);

    const listContainer = el("div", { className: "goal-list" });
    if (schedules.length === 0) {
      listContainer.appendChild(
        el("div", { className: "empty-state" }, [
          el("p", { textContent: "No scheduled reminders yet." }),
        ])
      );
    } else {
      for (const item of schedules) {
        const enabled = item.reminder_enabled !== false;
        listContainer.appendChild(
          el("article", { className: "goal-card" }, [
            el("div", { className: "goal-top" }, [
              el("div", { className: "goal-heading" }, [
                el("span", { className: "date-pill", textContent: item.time }),
                el("h3", { className: "goal-title", textContent: item.title }),
                item.goal_title
                  ? el("span", { className: "badge badge-completed", textContent: item.goal_title })
                  : null,
              ]),
              el("span", {
                className: `badge ${enabled ? "badge-active" : "badge-paused"}`,
                textContent: enabled ? "Active" : "Paused",
              }),
            ]),
            el("div", { className: "goal-meta" }, [
              el("span", { textContent: `Days: ${(item.days || []).map(capitalize).join(", ")}` }),
              item.notes ? el("span", { textContent: item.notes }) : null,
            ]),
            el("div", { className: "goal-controls" }, [
              el("button", {
                type: "button",
                className: "btn btn-sm",
                textContent: enabled ? "Pause Reminder" : "Enable Reminder",
                onClick: async () => {
                  try {
                    await updateSchedule(item.id, { reminder_enabled: !enabled });
                    await refreshReminderSchedules();
                    await loadAndRender();
                  } catch (err) {
                    showBanner(err.message, "error");
                  }
                },
              }),
              el("button", {
                type: "button",
                className: "btn btn-sm",
                textContent: "Delete",
                onClick: async () => {
                  try {
                    await deleteSchedule(item.id);
                    showBanner("Deleted reminder.", "success");
                    await refreshReminderSchedules();
                    await loadAndRender();
                  } catch (err) {
                    showBanner(err.message, "error");
                  }
                },
              }),
            ]),
          ])
        );
      }
    }

    const listCard = el("section", { className: "card" }, [
      el("h3", { className: "section-title", style: "margin-bottom: 12px;", textContent: "Your Schedule" }),
      listContainer,
    ]);

    root.replaceChildren(formCard, listCard);
  };

  await loadAndRender();
}
