/**
 * History / Log view.
 */

import { exportSnapshotJson, fetchHistory } from "../api.js";
import { el } from "../dom.js";

function buildReflectionBox(label, text) {
  const hasText = Boolean(text && text.trim());
  return el("div", { className: "reflection-box" }, [
    el("h4", { className: "reflection-label", textContent: label }),
    el("p", {
      className: hasText ? "reflection-text" : "reflection-text reflection-empty",
      textContent: hasText ? text : "—",
    }),
  ]);
}

function buildLogCard(entry) {
  const badgeContainer = el("div", { className: "attendance-badges" });
  if (entry.attendance_entries.length === 0) {
    badgeContainer.appendChild(
      el("span", { className: "badge badge-neutral", textContent: "No goals recorded" })
    );
  } else {
    for (const item of entry.attendance_entries) {
      badgeContainer.appendChild(
        el("span", {
          className: `badge badge-${item.status}`,
          textContent: item.display,
          title: item.goal_found ? `Goal ID: ${item.goal_id}` : `Unresolved Goal ID: ${item.goal_id}`,
        })
      );
    }
  }

  return el("article", { className: "log-card" }, [
    el("div", { className: "log-top" }, [
      el("span", { className: "date-pill", textContent: entry.date }),
      el("span", {
        className: "badge badge-neutral",
        textContent: entry.attendance_summary.label,
      }),
    ]),
    badgeContainer,
    el("div", { className: "reflections-grid" }, [
      buildReflectionBox("Goods (Ups)", entry.goods),
      buildReflectionBox("Bads (Downs)", entry.bads),
      buildReflectionBox("Notes", entry.notes),
    ]),
  ]);
}

export async function renderHistoryView(root, { showBanner }) {
  root.replaceChildren(el("div", { className: "card", textContent: "Loading history..." }));

  let filterDate = "";
  let filterGoalId = "";

  const initialData = await fetchHistory();

  const card = el("section", { className: "card" });
  card.appendChild(
    el("div", { className: "section-header" }, [
      el("div", {}, [
        el("h2", { className: "section-title", textContent: "History / Log" }),
        el("span", {
          className: "section-meta",
          textContent: "Reverse-chronological timeline of saved daily logs.",
        }),
      ]),
      el("button", {
        type: "button",
        className: "btn btn-sm",
        textContent: "Export JSON",
        title: "Download local snapshot as delta_data.json",
        onClick: () => exportSnapshotJson(),
      }),
    ])
  );

  const dateFilterInput = el("input", {
    type: "date",
    id: "history-filter-date",
  });

  const goalFilterSelect = el("select", { id: "history-filter-goal" });
  const populateGoalOptions = (goals) => {
    const previous = filterGoalId;
    goalFilterSelect.replaceChildren(el("option", { value: "", textContent: "All goals" }));
    for (const goal of goals) {
      const option = el("option", {
        value: goal.id,
        textContent: `${goal.title} (${goal.id})`,
      });
      if (goal.id === previous) option.selected = true;
      goalFilterSelect.appendChild(option);
    }
  };
  populateGoalOptions(initialData.goals);

  const listContainer = el("div", { className: "history-list" });

  const renderLogs = (logs) => {
    listContainer.replaceChildren();
    if (logs.length === 0) {
      const isFiltered = Boolean(filterDate || filterGoalId);
      listContainer.appendChild(
        el("div", { className: "empty-state" }, [
          el("p", {
            textContent: isFiltered
              ? "No daily logs match the selected filters."
              : "No daily logs saved yet.",
          }),
          el("p", {
            className: "section-meta",
            textContent: isFiltered
              ? "Clear filters to view all saved logs."
              : "Complete your first check-in on the Today tab to see it here.",
          }),
        ])
      );
      return;
    }

    for (const entry of logs) {
      listContainer.appendChild(buildLogCard(entry));
    }
  };

  const applyFilters = async () => {
    try {
      const data = await fetchHistory({ date: filterDate, goalId: filterGoalId });
      populateGoalOptions(data.goals);
      renderLogs(data.logs);
    } catch (err) {
      showBanner(err.message, "error");
    }
  };

  dateFilterInput.addEventListener("change", () => {
    filterDate = dateFilterInput.value.trim();
    applyFilters();
  });

  goalFilterSelect.addEventListener("change", () => {
    filterGoalId = goalFilterSelect.value;
    applyFilters();
  });

  const clearBtn = el("button", {
    type: "button",
    className: "btn btn-sm",
    textContent: "Clear Filters",
    onClick: () => {
      filterDate = "";
      filterGoalId = "";
      dateFilterInput.value = "";
      goalFilterSelect.value = "";
      applyFilters();
    },
  });

  card.appendChild(
    el("div", { className: "filter-bar" }, [
      el("div", { className: "field" }, [
        el("label", { className: "field-label", for: "history-filter-date", textContent: "Filter by date" }),
        dateFilterInput,
      ]),
      el("div", { className: "field" }, [
        el("label", { className: "field-label", for: "history-filter-goal", textContent: "Filter by goal" }),
        goalFilterSelect,
      ]),
      clearBtn,
    ])
  );

  card.appendChild(listContainer);
  renderLogs(initialData.logs);
  root.replaceChildren(card);
}
