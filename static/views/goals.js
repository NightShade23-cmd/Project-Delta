/**
 * Goals & Deadlines view.
 */

import {
  createGoal,
  fetchGoals,
  resetGoalStart,
  updateGoalDeadline,
  updateGoalStatus,
} from "../core/api.js";
import { capitalize, el, formatDeadline } from "../helpers/dom.js";

const STATUS_OPTIONS = ["active", "completed", "paused"];
const FILTER_OPTIONS = ["all", "active", "completed", "paused"];

export async function renderGoalsView(root, { showBanner }, initialFilter = "all") {
  let activeFilter = initialFilter;

  root.replaceChildren(el("div", { className: "card", textContent: "Loading goals..." }));
  const initialData = await fetchGoals("all");
  const today = initialData.today;

  const rerenderList = async () => {
    const { goals } = await fetchGoals(activeFilter);
    goalsListContainer.replaceChildren();

    if (goals.length === 0) {
      const label = activeFilter === "all" ? "No goals created yet." : `No ${activeFilter} goals.`;
      goalsListContainer.appendChild(
        el("div", { className: "empty-state" }, [
          el("p", { textContent: label }),
          el("p", {
            className: "section-meta",
            textContent: activeFilter === "all" ? "Use the Add Goal form above to create your first goal." : "Try selecting another status filter.",
          }),
        ])
      );
      return;
    }

    for (const goal of goals) {
      goalsListContainer.appendChild(buildGoalCard(goal));
    }
  };

  const buildGoalCard = (goal) => {
    const statusSelect = el("select", { "aria-label": `Status for ${goal.title}` });
    for (const opt of STATUS_OPTIONS) {
      const optionEl = el("option", { value: opt, textContent: capitalize(opt) });
      if (opt === goal.status) optionEl.selected = true;
      statusSelect.appendChild(optionEl);
    }

    statusSelect.addEventListener("change", async () => {
      try {
        await updateGoalStatus(goal.id, statusSelect.value);
        showBanner(`Updated "${goal.title}" status to ${statusSelect.value}.`, "success");
        await rerenderList();
      } catch (err) {
        showBanner(err.message, "error");
        statusSelect.value = goal.status;
      }
    });

    const deadlineInput = el("input", {
      type: "date",
      "aria-label": `Deadline for ${goal.title}`,
    });
    deadlineInput.value = goal.deadline || "";

    const saveDeadlineBtn = el("button", {
      type: "button",
      className: "btn btn-sm",
      textContent: "Save Deadline",
      onClick: async () => {
        try {
          const nextValue = deadlineInput.value.trim() === "" ? null : deadlineInput.value.trim();
          await updateGoalDeadline(goal.id, nextValue);
          showBanner(
            nextValue
              ? `Updated deadline for "${goal.title}" to ${nextValue}.`
              : `Cleared deadline for "${goal.title}".`,
            "success"
          );
          await rerenderList();
        } catch (err) {
          showBanner(err.message, "error");
        }
      },
    });

    const clearDeadlineBtn = el("button", {
      type: "button",
      className: "btn btn-sm",
      textContent: "Clear",
      disabled: goal.deadline === null,
      onClick: async () => {
        try {
          await updateGoalDeadline(goal.id, null);
          showBanner(`Cleared deadline for "${goal.title}".`, "success");
          await rerenderList();
        } catch (err) {
          showBanner(err.message, "error");
        }
      },
    });

    const resetBtn = el("button", {
      type: "button",
      className: "btn btn-sm",
      textContent: "Reset Start Date",
      title: `Set start_date to today (${today}) without dropping previous attendance records`,
      onClick: async () => {
        try {
          const { goal: updated } = await resetGoalStart(goal.id);
          showBanner(
            `Logged a new start for "${goal.title}" (start date set to ${updated.start_date}). Previous attendance records were kept.`,
            "info"
          );
          await rerenderList();
        } catch (err) {
          showBanner(err.message, "error");
        }
      },
    });

    return el("article", { className: "goal-card" }, [
      el("div", { className: "goal-top" }, [
        el("div", { className: "goal-heading" }, [
          el("h3", { className: "goal-title", textContent: goal.title }),
        ]),
        el("span", {
          className: `badge badge-${goal.status}`,
          textContent: capitalize(goal.status),
        }),
      ]),
      el("div", { className: "goal-meta" }, [
        el("span", { textContent: `Start Date: ${goal.start_date}` }),
        el("span", { textContent: `Deadline: ${formatDeadline(goal.deadline)}` }),
      ]),
      el("div", { className: "goal-controls" }, [
        el("label", { className: "inline-control" }, ["Status:", statusSelect]),
        el("label", { className: "inline-control" }, [
          "Deadline:",
          deadlineInput,
          saveDeadlineBtn,
          clearDeadlineBtn,
        ]),
        resetBtn,
      ]),
    ]);
  };

  // Add Goal Card
  const addCard = el("section", { className: "card" });
  const welcomeNotice =
    initialData.goals.length === 0
      ? el("p", {
          className: "notice-inline hint-text",
          textContent:
            "Welcome to Delta — add your first goal below to start tracking daily check-ins. Tap the Delta logo at the top-left anytime to open all sections.",
        })
      : null;
  if (welcomeNotice) addCard.appendChild(welcomeNotice);

  addCard.appendChild(
    el("div", { className: "section-header" }, [
      el("div", {}, [
        el("h2", { className: "section-title", textContent: "Add Goal" }),
        el("span", {
          className: "section-meta hint-text",
          textContent: "Leave deadline empty if the goal has no target date.",
        }),
      ]),
    ])
  );

  const titleInput = el("input", {
    type: "text",
    id: "goal-title",
    placeholder: "Goal title",
    required: true,
  });
  const startDateInput = el("input", {
    type: "date",
    id: "goal-start-date",
    required: true,
  });
  startDateInput.value = today;

  const newDeadlineInput = el("input", {
    type: "date",
    id: "goal-deadline",
  });

  const newStatusSelect = el("select", { id: "goal-status" });
  for (const opt of STATUS_OPTIONS) {
    const optionEl = el("option", { value: opt, textContent: capitalize(opt) });
    if (opt === "active") optionEl.selected = true;
    newStatusSelect.appendChild(optionEl);
  }

  const addSubmitBtn = el("button", {
    type: "submit",
    className: "btn btn-primary",
    textContent: "Add Goal",
  });

  const addForm = el("form", {}, [
    el("div", { className: "form-grid" }, [
      el("div", { className: "field" }, [
        el("label", { className: "field-label", for: "goal-title", textContent: "Title (required)" }),
        titleInput,
      ]),
      el("div", { className: "field" }, [
        el("label", { className: "field-label", for: "goal-start-date", textContent: "Start Date" }),
        startDateInput,
      ]),
      el("div", { className: "field" }, [
        el("label", { className: "field-label", for: "goal-deadline" }, [
          "Deadline ",
          el("span", { className: "field-hint", textContent: "(optional)" }),
        ]),
        newDeadlineInput,
      ]),
      el("div", { className: "field" }, [
        el("label", { className: "field-label", for: "goal-status", textContent: "Status" }),
        newStatusSelect,
      ]),
    ]),
    el("div", { className: "actions-row" }, [addSubmitBtn]),
  ]);

  addForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const title = titleInput.value.trim();
    if (!title) {
      showBanner("Goal title is required.", "error");
      return;
    }

    addSubmitBtn.disabled = true;
    try {
      const deadlineVal = newDeadlineInput.value.trim();
      const { goal } = await createGoal({
        title,
        start_date: startDateInput.value || today,
        deadline: deadlineVal === "" ? null : deadlineVal,
        status: newStatusSelect.value,
      });
      titleInput.value = "";
      startDateInput.value = today;
      newDeadlineInput.value = "";
      newStatusSelect.value = "active";
      showBanner(`Added goal "${goal.title}".`, "success");
      await rerenderList();
    } catch (err) {
      showBanner(err.message, "error");
    } finally {
      addSubmitBtn.disabled = false;
    }
  });

  addCard.appendChild(addForm);

  // Goals List Card
  const listCard = el("section", { className: "card" });
  const filterPills = el("div", { className: "status-pills", role: "group", "aria-label": "Filter goals by status" });

  const syncPills = () => {
    for (const btn of filterPills.querySelectorAll(".filter-pill")) {
      btn.classList.toggle("is-active", btn.dataset.status === activeFilter);
    }
  };

  for (const status of FILTER_OPTIONS) {
    filterPills.appendChild(
      el("button", {
        type: "button",
        className: `filter-pill${status === activeFilter ? " is-active" : ""}`,
        "data-status": status,
        textContent: capitalize(status),
        onClick: async () => {
          activeFilter = status;
          syncPills();
          try {
            await rerenderList();
          } catch (err) {
            showBanner(err.message, "error");
          }
        },
      })
    );
  }

  listCard.appendChild(
    el("div", { className: "section-header" }, [
      el("h2", { className: "section-title", textContent: "All Goals" }),
      filterPills,
    ])
  );

  const goalsListContainer = el("div", { className: "goal-list" });
  listCard.appendChild(goalsListContainer);

  root.replaceChildren(addCard, listCard);
  await rerenderList();
}
