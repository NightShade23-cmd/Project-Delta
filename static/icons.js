/**
 * Minimal monochrome stroke icons (hidden automatically when Show Icons is off).
 */

const SVG_NS = "http://www.w3.org/2000/svg";

const PATHS = {
  menu: ["M4 7h16", "M4 12h16", "M4 17h16"],
  today: ["M12 8v4l3 2", "M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18z"],
  goals: ["M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18z", "M12 7a5 5 0 1 0 0 10a5 5 0 0 0 0-10z", "M12 11a1 1 0 1 0 0 2a1 1 0 0 0 0-2z"],
  bucket: ["M5 6h14", "M5 12h14", "M5 18h9", "M16 18l2 2 4-4"],
  resources: ["M6 3h9l4 4v14H6z", "M14 3v5h5", "M9 13h6", "M9 17h6"],
  time: ["M12 6v6l4 2", "M9 2h6", "M12 22a8 8 0 1 0 0-16a8 8 0 0 0 0 16z"],
  schedule: ["M4 5h16v16H4z", "M8 3v4", "M16 3v4", "M4 10h16"],
  reports: ["M5 19V11", "M12 19V5", "M19 19v-7"],
  history: ["M3 12a9 9 0 1 0 3-6.7L3 8", "M3 3v5h5", "M12 7v5l3 2"],
  settings: ["M12 9a3 3 0 1 0 0 6a3 3 0 0 0 0-6z", "M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1-2 2-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5v.2h-2.8V20a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1-2-2 .1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H4v-2.8h.2a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1 2-2 .1.1a1.6 1.6 0 0 0 1.8.3 1.6 1.6 0 0 0 1-1.5V4h2.8v.2a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1 2 2-.1.1a1.6 1.6 0 0 0-.3 1.8 1.6 1.6 0 0 0 1.5 1h.2v2.8H20a1.6 1.6 0 0 0-1.5 1z"],
  folder: ["M3 6h6l2 2h10v11H3z"],
  file: ["M6 3h9l4 4v14H6z", "M14 3v5h5"],
  chevronRight: ["M9 6l6 6-6 6"],
  chevronDown: ["M6 9l6 6 6-6"],
  plus: ["M12 5v14", "M5 12h14"],
};

export function iconEl(name, size = 16) {
  const wrap = document.createElement("span");
  wrap.className = "ui-icon";
  wrap.setAttribute("aria-hidden", "true");

  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.6");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");

  for (const d of PATHS[name] || PATHS.file) {
    const p = document.createElementNS(SVG_NS, "path");
    p.setAttribute("d", d);
    svg.appendChild(p);
  }
  wrap.appendChild(svg);
  return wrap;
}
