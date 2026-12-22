/**
 * Weekly & Monthly Progress Reports view with inline SVG charts.
 */

import { fetchMonthlyReport, fetchWeeklyReport, localTodayIso } from "../core/api.js";
import {
  renderAttendanceChart,
  renderGoalBarList,
  renderTimeChart,
  renderTrendLineChart,
} from "../helpers/charts.js";
import { el } from "../helpers/dom.js";

export async function renderReportsView(root, { showBanner }) {
  let mode = "weekly";
  let lineMetric = "attendance";
  let weeklyRef = localTodayIso();
  let monthlyRef = localTodayIso().slice(0, 7);

  const loadAndRender = async () => {
    root.replaceChildren(el("div", { className: "card", textContent: "Loading report..." }));
    let report;
    try {
      report =
        mode === "weekly"
          ? await fetchWeeklyReport(weeklyRef)
          : await fetchMonthlyReport(monthlyRef);
    } catch (err) {
      root.replaceChildren(
        el("section", { className: "card" }, [
          el("h2", { className: "section-title", textContent: "Progress Reports" }),
          el("div", { className: "empty-state", style: "margin-top: 12px;" }, [
            el("p", { textContent: "Reports require connecting to the PC server." }),
            el("p", { className: "section-meta", textContent: err.message }),
          ]),
        ])
      );
      showBanner(`Could not load report: ${err.message}`, "error");
      return;
    }

    const weeklyBtn = el("button", {
      type: "button",
      className: `filter-pill${mode === "weekly" ? " is-active" : ""}`,
      textContent: "Weekly",
      onClick: () => {
        mode = "weekly";
        loadAndRender();
      },
    });
    const monthlyBtn = el("button", {
      type: "button",
      className: `filter-pill${mode === "monthly" ? " is-active" : ""}`,
      textContent: "Monthly",
      onClick: () => {
        mode = "monthly";
        loadAndRender();
      },
    });

    const prevBtn = el("button", {
      type: "button",
      className: "btn btn-sm",
      textContent: "← Prev",
      onClick: () => {
        if (mode === "weekly") weeklyRef = report.prev_ref;
        else monthlyRef = report.prev_ref;
        loadAndRender();
      },
    });
    const nextBtn = el("button", {
      type: "button",
      className: "btn btn-sm",
      textContent: "Next →",
      onClick: () => {
        if (mode === "weekly") weeklyRef = report.next_ref;
        else monthlyRef = report.next_ref;
        loadAndRender();
      },
    });

    const s = report.summary;

    const headerCard = el("section", { className: "card" }, [
      el("div", { className: "section-header" }, [
        el("div", {}, [
          el("h2", { className: "section-title", textContent: "Progress Reports" }),
          el("span", { className: "section-meta", textContent: report.label }),
        ]),
        el("div", { className: "header-actions" }, [
          el("div", { className: "status-pills" }, [weeklyBtn, monthlyBtn]),
          prevBtn,
          nextBtn,
        ]),
      ]),
      el("div", { className: "kpi-grid" }, [
        el("div", { className: "kpi-card" }, [
          el("span", { className: "kpi-label", textContent: "Attendance Rate" }),
          el("span", { className: "kpi-value", textContent: `${s.attendance_rate}%` }),
        ]),
        el("div", { className: "kpi-card" }, [
          el("span", { className: "kpi-label", textContent: "Present / Total" }),
          el("span", { className: "kpi-value", textContent: `${s.present}/${s.total_checks}` }),
        ]),
        el("div", { className: "kpi-card" }, [
          el("span", { className: "kpi-label", textContent: "Time Recorded" }),
          el("span", { className: "kpi-value", textContent: s.total_duration_label }),
        ]),
        el("div", { className: "kpi-card" }, [
          el("span", { className: "kpi-label", textContent: "Active Days" }),
          el("span", { className: "kpi-value", textContent: `${s.active_days}/${s.total_days}` }),
        ]),
      ]),
    ]);

    const lineContainer = el("div", {}, [renderTrendLineChart(report.daily, lineMetric)]);
    const lineAttBtn = el("button", {
      type: "button",
      className: `filter-pill${lineMetric === "attendance" ? " is-active" : ""}`,
      textContent: "Attendance %",
      onClick: () => {
        lineMetric = "attendance";
        lineAttBtn.classList.add("is-active");
        lineTimeBtn.classList.remove("is-active");
        lineContainer.replaceChildren(renderTrendLineChart(report.daily, lineMetric));
      },
    });
    const lineTimeBtn = el("button", {
      type: "button",
      className: `filter-pill${lineMetric === "time" ? " is-active" : ""}`,
      textContent: "Time Invested",
      onClick: () => {
        lineMetric = "time";
        lineTimeBtn.classList.add("is-active");
        lineAttBtn.classList.remove("is-active");
        lineContainer.replaceChildren(renderTrendLineChart(report.daily, lineMetric));
      },
    });

    const lineCard = el("section", { className: "card" }, [
      el("div", { className: "section-header" }, [
        el("h3", { className: "section-title", textContent: "Progress Line Graph" }),
        el("div", { className: "status-pills" }, [lineAttBtn, lineTimeBtn]),
      ]),
      lineContainer,
    ]);

    const attendanceCard = el("section", { className: "card" }, [
      el("h3", { className: "section-title", style: "margin-bottom: 10px;", textContent: "Attendance Trend (Bars)" }),
      renderAttendanceChart(report.daily),
    ]);

    const timeCard = el("section", { className: "card" }, [
      el("h3", { className: "section-title", style: "margin-bottom: 10px;", textContent: "Time Invested (Bars)" }),
      renderTimeChart(report.daily),
    ]);

    const goalsCard = el("section", { className: "card" }, [
      el("h3", { className: "section-title", style: "margin-bottom: 12px;", textContent: "By Goal / Skill" }),
      renderGoalBarList(report.by_goal),
    ]);

    root.replaceChildren(headerCard, lineCard, attendanceCard, timeCard, goalsCard);
  };

  await loadAndRender();
}
