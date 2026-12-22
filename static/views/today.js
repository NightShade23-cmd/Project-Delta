/**
 * Today (Daily Check-in) view.
 */

import { fetchToday, saveTodayLog } from "../core/api.js";
import { el, formatDeadline } from "../helpers/dom.js";

export async function renderTodayView(root, { showBanner, navigateTo }) {
  root.replaceChildren(el("div", { className: "card", textContent: "Loading today's check-in..." }));

  const data = await fetchToday();
  const { date, active_goals: activeGoals, log: existingLog } = data;

  const attendanceState = new Map();
  for (const goal of activeGoals) {
    const savedStatus = existingLog && existingLog.attendance ? existingLog.attendance[goal.id] : null;
    if (savedStatus === "present" || savedStatus === "missed") {
      attendanceState.set(goal.id, savedStatus);
    }
  }

  const card = el("section", { className: "card" });
  card.appendChild(
    el("div", { className: "section-header" }, [
      el("div", {}, [
        el("h2", { className: "section-title", textContent: "Today's Check-in" }),
        el("span", {
          className: "section-meta",
          textContent: "Mark attendance for active goals and log your daily reflection.",
        }),
      ]),
      el("span", { className: "date-pill", textContent: date }),
    ])
  );

  if (existingLog) {
    card.appendChild(
      el("p", {
        className: "notice-inline",
        textContent: `Saved entry found for ${date}. Submitting Save Day will update today's log in place without creating duplicates.`,
      })
    );
  }

  const form = el("form");

  // Active goals attendance section
  const goalsHeading = el("h3", {
    className: "field-label",
    textContent: `Active Goals (${activeGoals.length})`,
  });
  form.appendChild(el("div", { className: "field" }, [goalsHeading]));

  if (activeGoals.length === 0) {
    form.appendChild(
      el("div", { className: "empty-state" }, [
        el("p", {
          textContent: "No active goals yet. Add a goal (or reactivate a paused goal) to track daily attendance.",
        }),
        el(
          "button",
          {
            type: "button",
            className: "btn btn-primary",
            onClick: () => navigateTo("goals"),
          },
          "+ Add Your First Goal"
        ),
      ])
    );
  } else {
    const list = el("div", { className: "attendance-list" });
    for (const goal of activeGoals) {
      const presentBtn = el("button", {
        type: "button",
        className: "toggle-option",
        textContent: "Present",
        "aria-pressed": "false",
      });
      const missedBtn = el("button", {
        type: "button",
        className: "toggle-option",
        textContent: "Missed",
        "aria-pressed": "false",
      });

      const syncToggle = () => {
        const value = attendanceState.get(goal.id);
        presentBtn.classList.toggle("is-present", value === "present");
        presentBtn.setAttribute("aria-pressed", String(value === "present"));
        missedBtn.classList.toggle("is-missed", value === "missed");
        missedBtn.setAttribute("aria-pressed", String(value === "missed"));
      };

      presentBtn.addEventListener("click", () => {
        attendanceState.set(goal.id, "present");
        syncToggle();
      });
      missedBtn.addEventListener("click", () => {
        attendanceState.set(goal.id, "missed");
        syncToggle();
      });
      syncToggle();

      list.appendChild(
        el("div", { className: "attendance-row" }, [
          el("div", { className: "attendance-goal-info" }, [
            el("span", { className: "attendance-goal-title", textContent: goal.title }),
            el("span", {
              className: "attendance-goal-meta",
              textContent: `Started ${goal.start_date} · Deadline: ${formatDeadline(goal.deadline)}`,
            }),
          ]),
          el("div", { className: "toggle-group", role: "group", "aria-label": `Attendance for ${goal.title}` }, [
            presentBtn,
            missedBtn,
          ]),
        ])
      );
    }
    form.appendChild(list);
  }

  // Reflections inputs
  const goodsInput = el("textarea", {
    id: "today-goods",
    placeholder: "What went well today?",
  });
  goodsInput.value = existingLog ? existingLog.goods || "" : "";

  const badsInput = el("textarea", {
    id: "today-bads",
    placeholder: "Challenges, misses, or setbacks encountered.",
  });
  badsInput.value = existingLog ? existingLog.bads || "" : "";

  const notesInput = el("textarea", {
    id: "today-notes",
    placeholder: "Short observations or tactical adjustments for tomorrow.",
  });
  notesInput.value = existingLog ? existingLog.notes || "" : "";

  form.appendChild(
    el("div", { className: "field", style: "margin-top: 20px;" }, [
      el("label", { className: "field-label", for: "today-goods" }, [
        "Goods (Ups) ",
        el("span", { className: "field-hint", textContent: "— What went well today" }),
      ]),
      goodsInput,
    ])
  );
  form.appendChild(
    el("div", { className: "field" }, [
      el("label", { className: "field-label", for: "today-bads" }, [
        "Bads (Downs) ",
        el("span", { className: "field-hint", textContent: "— Challenges, misses, or setbacks" }),
      ]),
      badsInput,
    ])
  );
  form.appendChild(
    el("div", { className: "field" }, [
      el("label", { className: "field-label", for: "today-notes" }, [
        "Notes ",
        el("span", { className: "field-hint", textContent: "— Observations or adjustments for tomorrow" }),
      ]),
      notesInput,
    ])
  );

  const saveBtn = el("button", {
    type: "submit",
    className: "btn btn-primary",
    textContent: "Save Day",
  });
  form.appendChild(el("div", { className: "actions-row" }, [saveBtn]));

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    const attendance = {};
    for (const goal of activeGoals) {
      const value = attendanceState.get(goal.id);
      if (value !== "present" && value !== "missed") {
        showBanner(`Please mark Present or Missed for "${goal.title}" before saving.`, "error");
        return;
      }
      attendance[goal.id] = value;
    }

    saveBtn.disabled = true;
    try {
      const result = await saveTodayLog({
        attendance,
        goods: goodsInput.value,
        bads: badsInput.value,
        notes: notesInput.value,
      });
      showBanner(result.message || `Saved daily log for ${date}.`, "success");
      await renderTodayView(root, { showBanner, navigateTo });
    } catch (err) {
      showBanner(err.message, "error");
      saveBtn.disabled = false;
    }
  });

  card.appendChild(form);
  root.replaceChildren(card);
}
