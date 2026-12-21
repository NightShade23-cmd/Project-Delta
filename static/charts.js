/**
 * Zero-dependency inline SVG chart components for Delta V2 reports.
 */

import { el } from "./dom.js";

const SVG_NS = "http://www.w3.org/2000/svg";

function svgEl(tag, attrs = {}, children = []) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined) continue;
    node.setAttribute(k, String(v));
  }
  for (const child of Array.isArray(children) ? children : [children]) {
    if (!child) continue;
    node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

export function renderAttendanceChart(dailySeries) {
  const width = 680;
  const height = 220;
  const pad = { top: 20, right: 16, bottom: 38, left: 36 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const maxTotal = Math.max(1, ...dailySeries.map((d) => d.total || 0));
  const step = plotW / Math.max(1, dailySeries.length);
  const barW = Math.max(4, Math.min(34, step * 0.65));

  const svg = svgEl("svg", {
    viewBox: `0 0 ${width} ${height}`,
    class: "chart-svg",
    role: "img",
    "aria-label": "Attendance bar chart",
  });

  // Gridlines
  for (let i = 0; i <= maxTotal; i++) {
    if (maxTotal > 6 && i % Math.ceil(maxTotal / 4) !== 0 && i !== maxTotal) continue;
    const y = pad.top + plotH - (i / maxTotal) * plotH;
    svg.appendChild(
      svgEl("line", { x1: pad.left, y1: y, x2: width - pad.right, y2: y, stroke: "#e5e9f0", "stroke-width": 1 })
    );
    svg.appendChild(
      svgEl(
        "text",
        { x: pad.left - 8, y: y + 4, "text-anchor": "end", "font-size": 11, fill: "#5b6779" },
        String(i)
      )
    );
  }

  dailySeries.forEach((d, idx) => {
    const cx = pad.left + idx * step + step / 2;
    const x = cx - barW / 2;
    const presentH = (d.present / maxTotal) * plotH;
    const missedH = (d.missed / maxTotal) * plotH;

    const group = svgEl("g");
    group.appendChild(
      svgEl("title", {}, `${d.date}: ${d.present} Present, ${d.missed} Missed (${d.attendance_rate}%)`)
    );

    if (d.present > 0) {
      group.appendChild(
        svgEl("rect", {
          x,
          y: pad.top + plotH - presentH,
          width: barW,
          height: presentH,
          fill: "#16a34a",
          rx: 2,
        })
      );
    }
    if (d.missed > 0) {
      group.appendChild(
        svgEl("rect", {
          x,
          y: pad.top + plotH - presentH - missedH,
          width: barW,
          height: missedH,
          fill: "#dc2626",
          rx: 2,
        })
      );
    }
    if (d.total === 0) {
      group.appendChild(
        svgEl("rect", {
          x,
          y: pad.top + plotH - 2,
          width: barW,
          height: 2,
          fill: "#dfe4ec",
        })
      );
    }
    svg.appendChild(group);

    const showLabel = dailySeries.length <= 10 || idx === 0 || idx === dailySeries.length - 1 || (idx + 1) % 3 === 0;
    if (showLabel) {
      svg.appendChild(
        svgEl(
          "text",
          { x: cx, y: height - 14, "text-anchor": "middle", "font-size": 10, fill: "#5b6779" },
          d.label
        )
      );
    }
  });

  const legend = el("div", { className: "chart-legend" }, [
    el("span", { className: "legend-item" }, [el("span", { className: "legend-swatch is-present" }), "Present"]),
    el("span", { className: "legend-item" }, [el("span", { className: "legend-swatch is-missed" }), "Missed"]),
  ]);

  return el("div", { className: "chart-wrap" }, [svg, legend]);
}

export function renderTimeChart(dailySeries) {
  const width = 680;
  const height = 220;
  const pad = { top: 20, right: 16, bottom: 38, left: 46 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const maxMinutes = Math.max(30, ...dailySeries.map((d) => d.minutes || 0));
  const step = plotW / Math.max(1, dailySeries.length);
  const barW = Math.max(4, Math.min(34, step * 0.65));

  const svg = svgEl("svg", {
    viewBox: `0 0 ${width} ${height}`,
    class: "chart-svg",
    role: "img",
    "aria-label": "Time recorded bar chart",
  });

  for (let i = 0; i <= 4; i++) {
    const val = Math.round((maxMinutes / 4) * i);
    const y = pad.top + plotH - (val / maxMinutes) * plotH;
    svg.appendChild(
      svgEl("line", { x1: pad.left, y1: y, x2: width - pad.right, y2: y, stroke: "#e5e9f0", "stroke-width": 1 })
    );
    svg.appendChild(
      svgEl(
        "text",
        { x: pad.left - 8, y: y + 4, "text-anchor": "end", "font-size": 11, fill: "#5b6779" },
        `${val}m`
      )
    );
  }

  dailySeries.forEach((d, idx) => {
    const cx = pad.left + idx * step + step / 2;
    const x = cx - barW / 2;
    const h = (d.minutes / maxMinutes) * plotH;

    const group = svgEl("g");
    group.appendChild(svgEl("title", {}, `${d.date}: ${d.duration_label}`));
    group.appendChild(
      svgEl("rect", {
        x,
        y: pad.top + plotH - Math.max(2, h),
        width: barW,
        height: Math.max(2, h),
        fill: d.minutes > 0 ? "#1d4ed8" : "#dfe4ec",
        rx: 2,
      })
    );
    svg.appendChild(group);

    const showLabel = dailySeries.length <= 10 || idx === 0 || idx === dailySeries.length - 1 || (idx + 1) % 3 === 0;
    if (showLabel) {
      svg.appendChild(
        svgEl(
          "text",
          { x: cx, y: height - 14, "text-anchor": "middle", "font-size": 10, fill: "#5b6779" },
          d.label
        )
      );
    }
  });

  return el("div", { className: "chart-wrap" }, [svg]);
}

export function renderTrendLineChart(dailySeries, metric = "attendance") {
  const isTime = metric === "time";
  const width = 680;
  const height = 220;
  const pad = { top: 20, right: 20, bottom: 38, left: 46 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const values = dailySeries.map((d) => (isTime ? Number(d.minutes) || 0 : Number(d.attendance_rate) || 0));
  const maxVal = isTime ? Math.max(30, ...values) : 100;

  const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#1f3a52";
  const muted = getComputedStyle(document.documentElement).getPropertyValue("--text-muted").trim() || "#5b6779";
  const border = getComputedStyle(document.documentElement).getPropertyValue("--border").trim() || "#dce1e7";

  const svg = svgEl("svg", {
    viewBox: `0 0 ${width} ${height}`,
    class: "chart-svg",
    role: "img",
    "aria-label": isTime ? "Time trend line graph" : "Attendance rate line graph",
  });

  // Gridlines & Y labels
  for (let i = 0; i <= 4; i++) {
    const val = Math.round((maxVal / 4) * i);
    const y = pad.top + plotH - (val / maxVal) * plotH;
    svg.appendChild(
      svgEl("line", { x1: pad.left, y1: y, x2: width - pad.right, y2: y, stroke: border, "stroke-width": 1 })
    );
    svg.appendChild(
      svgEl(
        "text",
        { x: pad.left - 8, y: y + 4, "text-anchor": "end", "font-size": 11, fill: muted },
        isTime ? `${val}m` : `${val}%`
      )
    );
  }

  const count = Math.max(1, dailySeries.length);
  const points = dailySeries.map((d, idx) => {
    const x =
      count === 1
        ? pad.left + plotW / 2
        : pad.left + (idx / (count - 1)) * plotW;
    const val = values[idx];
    const y = pad.top + plotH - (val / maxVal) * plotH;
    return { x, y, val, entry: d, idx };
  });

  if (points.length > 0) {
    const linePath = points
      .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(" ");

    const areaPath = [
      `M${points[0].x.toFixed(1)} ${(pad.top + plotH).toFixed(1)}`,
      ...points.map((p) => `L${p.x.toFixed(1)} ${p.y.toFixed(1)}`),
      `L${points[points.length - 1].x.toFixed(1)} ${(pad.top + plotH).toFixed(1)}`,
      "Z",
    ].join(" ");

    svg.appendChild(
      svgEl("path", { d: areaPath, fill: accent, "fill-opacity": "0.14" })
    );
    svg.appendChild(
      svgEl("path", {
        d: linePath,
        fill: "none",
        stroke: accent,
        "stroke-width": 2.4,
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      })
    );
  }

  for (const p of points) {
    const tooltip = isTime
      ? `${p.entry.date}: ${p.entry.duration_label}`
      : `${p.entry.date}: ${p.entry.attendance_rate}% (${p.entry.present}/${p.entry.total} Present)`;
    const dotGroup = svgEl("g");
    dotGroup.appendChild(svgEl("title", {}, tooltip));
    dotGroup.appendChild(
      svgEl("circle", {
        cx: p.x.toFixed(1),
        cy: p.y.toFixed(1),
        r: dailySeries.length <= 14 ? 4.2 : 2.8,
        fill: accent,
        stroke: "#ffffff",
        "stroke-width": 1.4,
      })
    );
    svg.appendChild(dotGroup);

    const showLabel =
      dailySeries.length <= 10 || p.idx === 0 || p.idx === dailySeries.length - 1 || (p.idx + 1) % 3 === 0;
    if (showLabel) {
      svg.appendChild(
        svgEl(
          "text",
          { x: p.x.toFixed(1), y: height - 14, "text-anchor": "middle", "font-size": 10, fill: muted },
          p.entry.label
        )
      );
    }
  }

  return el("div", { className: "chart-wrap" }, [svg]);
}

export function renderGoalBarList(byGoal) {
  if (byGoal.length === 0) {
    return el("div", { className: "empty-state" }, [
      el("p", { textContent: "No attendance or time logged for this period yet." }),
    ]);
  }

  const list = el("div", { className: "goal-progress-list" });
  for (const item of byGoal) {
    const fill = el("div", {
      className: "progress-bar-fill",
      style: `width: ${Math.max(0, Math.min(100, item.attendance_rate))}%;`,
    });
    list.appendChild(
      el("div", { className: "goal-progress-row" }, [
        el("div", { className: "goal-progress-header" }, [
          el("span", { className: "goal-progress-title", textContent: item.goal_title }),
          el("span", {
            className: "section-meta",
            textContent: `${item.present}/${item.total} Present (${item.attendance_rate}%) · Time: ${item.duration_label}`,
          }),
        ]),
        el("div", { className: "progress-bar-track" }, [fill]),
      ])
    );
  }
  return list;
}
