/**
 * Reusable zero-dependency interactive Mind-Map editor for Delta.
 *
 * Supports mouse & touch dragging of nodes, background panning, zooming,
 * curved cubic Bezier SVG connectors, balanced auto-layout, inline editing,
 * color tagging, done toggles, starter templates, and debounced auto-save.
 */

import { el } from "./dom.js";

const SVG_NS = "http://www.w3.org/2000/svg";

const COLOR_OPTIONS = [
  { id: "accent", label: "Theme", hex: "var(--accent)" },
  { id: "emerald", label: "Emerald", hex: "#12805c" },
  { id: "gold", label: "Gold", hex: "#b78103" },
  { id: "crimson", label: "Crimson", hex: "#b42318" },
  { id: "violet", label: "Violet", hex: "#6941c6" },
  { id: "slate", label: "Slate", hex: "#475467" },
];

function nextNodeId(nodes) {
  let max = 0;
  const used = new Set();
  for (const n of nodes) {
    used.add(n.id);
    const m = /^n(\d+)$/.exec(n.id);
    if (m) max = Math.max(max, Number(m[1]));
  }
  let candidate = max + 1;
  while (used.has(`n${candidate}`)) candidate += 1;
  return `n${candidate}`;
}

function cloneMap(raw, rootTitle) {
  const nodes = Array.isArray(raw?.nodes) && raw.nodes.length > 0
    ? raw.nodes.map((n) => ({
        id: String(n.id),
        parent_id: n.parent_id ? String(n.parent_id) : null,
        title: String(n.title || "Untitled"),
        note: String(n.note || ""),
        done: Boolean(n.done),
        color: n.color || "accent",
        x: Number(n.x) || 0,
        y: Number(n.y) || 0,
      }))
    : [
        {
          id: "n1",
          parent_id: null,
          title: rootTitle || "Plan",
          note: "",
          done: false,
          color: "accent",
          x: 0,
          y: 0,
        },
      ];
  return { nodes };
}

function computeAutoLayout(nodes) {
  const root = nodes.find((n) => n.parent_id === null) || nodes[0];
  if (!root) return;
  const childrenByParent = new Map();
  for (const n of nodes) {
    if (n.parent_id) {
      if (!childrenByParent.has(n.parent_id)) childrenByParent.set(n.parent_id, []);
      childrenByParent.get(n.parent_id).push(n);
    }
  }

  const Y_GAP = 72;
  const X_GAP = 225;

  const measureHeight = (id) => {
    const kids = childrenByParent.get(id) || [];
    if (kids.length === 0) return Y_GAP;
    return kids.reduce((sum, kid) => sum + measureHeight(kid.id), 0);
  };

  const placeSubtree = (node, x, centerY, dir) => {
    node.x = Math.round(x);
    node.y = Math.round(centerY);
    const kids = childrenByParent.get(node.id) || [];
    if (kids.length === 0) return;
    const totalH = kids.reduce((sum, kid) => sum + measureHeight(kid.id), 0);
    let cursorY = centerY - totalH / 2;
    for (const kid of kids) {
      const kh = measureHeight(kid.id);
      placeSubtree(kid, x + dir * X_GAP, cursorY + kh / 2, dir);
      cursorY += kh;
    }
  };

  root.x = 0;
  root.y = 0;
  const topKids = childrenByParent.get(root.id) || [];
  const rightKids = [];
  const leftKids = [];
  topKids.forEach((kid, idx) => {
    if (idx % 2 === 0) rightKids.push(kid);
    else leftKids.push(kid);
  });

  const placeSide = (list, dir) => {
    if (list.length === 0) return;
    const totalH = list.reduce((sum, kid) => sum + measureHeight(kid.id), 0);
    let cursorY = -totalH / 2;
    for (const kid of list) {
      const kh = measureHeight(kid.id);
      placeSubtree(kid, dir * X_GAP, cursorY + kh / 2, dir);
      cursorY += kh;
    }
  };

  placeSide(rightKids, 1);
  placeSide(leftKids, -1);
}

function collectSubtreeIds(nodes, rootId) {
  const toRemove = new Set([rootId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const n of nodes) {
      if (n.parent_id && toRemove.has(n.parent_id) && !toRemove.has(n.id)) {
        toRemove.add(n.id);
        changed = true;
      }
    }
  }
  return toRemove;
}

function colorHex(colorId) {
  const found = COLOR_OPTIONS.find((c) => c.id === colorId);
  return found ? found.hex : "var(--accent)";
}

/**
 * Create an interactive mind-map editor widget.
 *
 * Options:
 *   - initialMap: { nodes: [...] }
 *   - rootTitle: fallback root title
 *   - onSave(map): async callback persisting the updated map
 *   - templates: optional [{ label, apply(addChildFn) }]
 *   - showDoneToggle: boolean (default true)
 */
export function createMindMapEditor({
  initialMap,
  rootTitle = "Plan",
  onSave,
  templates = [],
  showDoneToggle = true,
  height = 430,
}) {
  const map = cloneMap(initialMap, rootTitle);
  const rootNode = map.nodes.find((n) => n.parent_id === null) || map.nodes[0];

  // Auto-layout fresh maps that have children all stacked at (0,0)
  const nonRootAtOrigin = map.nodes.some(
    (n) => n.parent_id !== null && n.x === 0 && n.y === 0
  );
  if (nonRootAtOrigin && map.nodes.length > 1) {
    computeAutoLayout(map.nodes);
  }

  let selectedId = rootNode ? rootNode.id : null;
  let zoom = 1;
  let panX = 0;
  let panY = 0;
  let saveTimer = null;
  let dirty = false;

  const container = el("div", { className: "mindmap-root" });
  const saveStatusEl = el("span", { className: "section-meta mindmap-status", textContent: "Saved" });
  const zoomLabel = el("span", { className: "mindmap-zoom-label", textContent: "100%" });

  const viewport = el("div", {
    className: "mindmap-viewport",
    style: `height: ${height}px;`,
  });
  const world = el("div", { className: "mindmap-world" });
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "mindmap-links");
  svg.setAttribute("aria-hidden", "true");
  const nodesLayer = el("div", { className: "mindmap-nodes" });
  world.appendChild(svg);
  world.appendChild(nodesLayer);
  viewport.appendChild(world);

  const inspector = el("div", { className: "mindmap-inspector" });

  const persistNow = async () => {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    if (!onSave) return;
    saveStatusEl.textContent = "Saving...";
    try {
      await onSave({ nodes: map.nodes.map((n) => ({ ...n })) });
      dirty = false;
      saveStatusEl.textContent = "Saved";
    } catch (err) {
      saveStatusEl.textContent = "Save failed";
      throw err;
    }
  };

  const scheduleSave = () => {
    dirty = true;
    saveStatusEl.textContent = "Unsaved...";
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      persistNow().catch(() => {});
    }, 450);
  };

  const applyTransform = () => {
    const w = viewport.clientWidth || 680;
    const h = viewport.clientHeight || height;
    world.style.transform = `translate(${w / 2 + panX}px, ${h / 2 + panY}px) scale(${zoom})`;
    zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
  };

  const fitToView = () => {
    if (map.nodes.length === 0) return;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const n of map.nodes) {
      minX = Math.min(minX, n.x - 100);
      maxX = Math.max(maxX, n.x + 100);
      minY = Math.min(minY, n.y - 36);
      maxY = Math.max(maxY, n.y + 36);
    }
    const vw = Math.max(280, viewport.clientWidth || 680);
    const vh = Math.max(220, viewport.clientHeight || height);
    const spanX = Math.max(220, maxX - minX + 60);
    const spanY = Math.max(160, maxY - minY + 60);
    zoom = Math.max(0.45, Math.min(1.25, Math.min(vw / spanX, vh / spanY)));
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    panX = -centerX * zoom;
    panY = -centerY * zoom;
    applyTransform();
  };

  const addChildNode = (parentId, title = "New branch", extra = {}) => {
    const parent = map.nodes.find((n) => n.id === parentId) || rootNode;
    if (!parent) return null;
    const siblings = map.nodes.filter((n) => n.parent_id === parent.id);
    const dir = parent.parent_id === null ? (siblings.length % 2 === 0 ? 1 : -1) : (parent.x >= 0 ? 1 : -1);
    const newNode = {
      id: nextNodeId(map.nodes),
      parent_id: parent.id,
      title,
      note: extra.note || "",
      done: Boolean(extra.done),
      color: extra.color || parent.color || "accent",
      x: Math.round(parent.x + dir * 215),
      y: Math.round(parent.y + (siblings.length - Math.floor(siblings.length / 2)) * 68),
    };
    map.nodes.push(newNode);
    return newNode;
  };

  const renderLinks = () => {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    const byId = new Map(map.nodes.map((n) => [n.id, n]));
    for (const node of map.nodes) {
      if (!node.parent_id) continue;
      const parent = byId.get(node.parent_id);
      if (!parent) continue;
      const dx = (node.x - parent.x) * 0.5;
      const path = document.createElementNS(SVG_NS, "path");
      path.setAttribute(
        "d",
        `M ${parent.x} ${parent.y} C ${parent.x + dx} ${parent.y}, ${node.x - dx} ${node.y}, ${node.x} ${node.y}`
      );
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", colorHex(node.color));
      path.setAttribute("stroke-opacity", "0.55");
      path.setAttribute("stroke-width", "2.2");
      path.setAttribute("stroke-linecap", "round");
      svg.appendChild(path);
    }
  };

  const renderInspector = (focusTitle = false) => {
    const node = map.nodes.find((n) => n.id === selectedId);
    if (!node) {
      inspector.replaceChildren(
        el("span", { className: "section-meta", textContent: "Select any node to edit, branch, or color it." })
      );
      return;
    }
    const isRoot = node.parent_id === null;

    const titleInput = el("input", {
      type: "text",
      className: "mindmap-inspector-input",
      placeholder: "Node title",
    });
    titleInput.value = node.title;
    titleInput.addEventListener("input", () => {
      node.title = titleInput.value || "Untitled";
      const chip = nodesLayer.querySelector(`[data-node-id="${node.id}"] .mm-node-title`);
      if (chip) chip.textContent = node.title;
      scheduleSave();
    });

    const noteInput = el("input", {
      type: "text",
      className: "mindmap-inspector-input",
      placeholder: "Short note (optional)",
    });
    noteInput.value = node.note;
    noteInput.addEventListener("input", () => {
      node.note = noteInput.value;
      const chip = nodesLayer.querySelector(`[data-node-id="${node.id}"]`);
      if (chip) chip.title = node.note || node.title;
      scheduleSave();
    });

    const doneBox = el("input", { type: "checkbox" });
    doneBox.checked = Boolean(node.done);
    doneBox.addEventListener("change", () => {
      node.done = doneBox.checked;
      renderNodes();
      scheduleSave();
    });

    const colorsRow = el("div", { className: "mm-color-row", role: "group", "aria-label": "Node color" });
    for (const c of COLOR_OPTIONS) {
      colorsRow.appendChild(
        el("button", {
          type: "button",
          className: `mm-color-dot${node.color === c.id ? " is-selected" : ""}`,
          style: `background: ${c.hex};`,
          title: c.label,
          "aria-label": c.label,
          onClick: () => {
            node.color = c.id;
            renderLinks();
            renderNodes();
            renderInspector();
            scheduleSave();
          },
        })
      );
    }

    const addChildBtn = el("button", {
      type: "button",
      className: "btn btn-sm btn-primary",
      textContent: "+ Child",
      onClick: () => {
        const created = addChildNode(node.id, "New step");
        if (created) {
          selectedId = created.id;
          renderAll();
          renderInspector(true);
          scheduleSave();
        }
      },
    });

    const deleteBtn = el("button", {
      type: "button",
      className: "btn btn-sm",
      textContent: "Delete",
      disabled: isRoot,
      onClick: () => {
        if (isRoot) return;
        const removeIds = collectSubtreeIds(map.nodes, node.id);
        map.nodes = map.nodes.filter((n) => !removeIds.has(n.id));
        selectedId = rootNode.id;
        renderAll();
        scheduleSave();
      },
    });

    inspector.replaceChildren(
      el("div", { className: "mm-inspector-grid" }, [
        titleInput,
        noteInput,
        el("div", { className: "mm-inspector-actions" }, [
          showDoneToggle
            ? el("label", { className: "inline-control" }, [doneBox, "Done"])
            : null,
          colorsRow,
          addChildBtn,
          deleteBtn,
        ]),
      ])
    );

    if (focusTitle) {
      titleInput.focus();
      titleInput.select();
    }
  };

  const renderNodes = () => {
    nodesLayer.replaceChildren();
    for (const node of map.nodes) {
      const isRoot = node.parent_id === null;
      const isSelected = node.id === selectedId;
      const nodeEl = el(
        "div",
        {
          className: `mm-node${isRoot ? " is-root" : ""}${isSelected ? " is-selected" : ""}${node.done ? " is-done" : ""}`,
          "data-node-id": node.id,
          title: node.note || node.title,
          style: `left: ${node.x}px; top: ${node.y}px; --node-accent: ${colorHex(node.color)};`,
        },
        [
          el("span", { className: "mm-node-dot", "aria-hidden": "true" }),
          el("span", { className: "mm-node-title", textContent: node.title }),
        ]
      );

      let dragging = false;
      let startPX = 0;
      let startPY = 0;
      let origX = 0;
      let origY = 0;
      let moved = false;

      nodeEl.addEventListener("pointerdown", (event) => {
        event.stopPropagation();
        dragging = true;
        moved = false;
        startPX = event.clientX;
        startPY = event.clientY;
        origX = node.x;
        origY = node.y;
        nodeEl.setPointerCapture(event.pointerId);
        selectedId = node.id;
        for (const elNode of nodesLayer.querySelectorAll(".mm-node")) {
          elNode.classList.toggle("is-selected", elNode.dataset.nodeId === selectedId);
        }
        renderInspector();
      });

      nodeEl.addEventListener("pointermove", (event) => {
        if (!dragging) return;
        const dx = (event.clientX - startPX) / zoom;
        const dy = (event.clientY - startPY) / zoom;
        if (Math.abs(dx) > 2 || Math.abs(dy) > 2) moved = true;
        node.x = Math.round(origX + dx);
        node.y = Math.round(origY + dy);
        nodeEl.style.left = `${node.x}px`;
        nodeEl.style.top = `${node.y}px`;
        renderLinks();
      });

      nodeEl.addEventListener("pointerup", (event) => {
        if (!dragging) return;
        dragging = false;
        try {
          nodeEl.releasePointerCapture(event.pointerId);
        } catch {}
        if (moved) scheduleSave();
      });

      nodeEl.addEventListener("dblclick", (event) => {
        event.stopPropagation();
        selectedId = node.id;
        renderInspector(true);
      });

      nodesLayer.appendChild(nodeEl);
    }
  };

  const renderAll = () => {
    renderLinks();
    renderNodes();
    renderInspector();
  };

  // Pan background
  let panning = false;
  let panStartX = 0;
  let panStartY = 0;
  let origPanX = 0;
  let origPanY = 0;

  viewport.addEventListener("pointerdown", (event) => {
    if (event.target.closest(".mm-node")) return;
    panning = true;
    panStartX = event.clientX;
    panStartY = event.clientY;
    origPanX = panX;
    origPanY = panY;
    viewport.setPointerCapture(event.pointerId);
    viewport.classList.add("is-panning");
  });

  viewport.addEventListener("pointermove", (event) => {
    if (!panning) return;
    panX = origPanX + (event.clientX - panStartX);
    panY = origPanY + (event.clientY - panStartY);
    applyTransform();
  });

  viewport.addEventListener("pointerup", (event) => {
    if (!panning) return;
    panning = false;
    viewport.classList.remove("is-panning");
    try {
      viewport.releasePointerCapture(event.pointerId);
    } catch {}
  });

  viewport.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      const delta = event.deltaY > 0 ? -0.1 : 0.1;
      zoom = Math.max(0.4, Math.min(2, zoom + delta));
      applyTransform();
    },
    { passive: false }
  );

  // Toolbar
  const toolbar = el("div", { className: "mindmap-toolbar" }, [
    el("div", { className: "header-actions" }, [
      el("button", {
        type: "button",
        className: "btn btn-sm btn-primary",
        textContent: "+ Branch",
        onClick: () => {
          const targetId = selectedId || rootNode.id;
          const created = addChildNode(targetId, "New branch");
          if (created) {
            selectedId = created.id;
            renderAll();
            renderInspector(true);
            scheduleSave();
          }
        },
      }),
      el("button", {
        type: "button",
        className: "btn btn-sm",
        textContent: "Auto-Layout",
        onClick: () => {
          computeAutoLayout(map.nodes);
          renderAll();
          fitToView();
          scheduleSave();
        },
      }),
      ...templates.map((tpl) =>
        el("button", {
          type: "button",
          className: "btn btn-sm",
          textContent: tpl.label,
          onClick: () => {
            tpl.apply((parentId, title, extra) => addChildNode(parentId || rootNode.id, title, extra));
            computeAutoLayout(map.nodes);
            renderAll();
            fitToView();
            scheduleSave();
          },
        })
      ),
    ]),
    el("div", { className: "header-actions" }, [
      el("button", {
        type: "button",
        className: "btn btn-sm",
        textContent: "−",
        title: "Zoom out",
        onClick: () => {
          zoom = Math.max(0.4, zoom - 0.15);
          applyTransform();
        },
      }),
      zoomLabel,
      el("button", {
        type: "button",
        className: "btn btn-sm",
        textContent: "+",
        title: "Zoom in",
        onClick: () => {
          zoom = Math.min(2, zoom + 0.15);
          applyTransform();
        },
      }),
      el("button", {
        type: "button",
        className: "btn btn-sm",
        textContent: "Fit",
        onClick: fitToView,
      }),
      saveStatusEl,
      el("button", {
        type: "button",
        className: "btn btn-sm",
        textContent: "Save",
        onClick: () => {
          persistNow().catch(() => {});
        },
      }),
    ]),
  ]);

  container.appendChild(toolbar);
  container.appendChild(viewport);
  container.appendChild(inspector);

  renderAll();
  requestAnimationFrame(fitToView);

  return {
    element: container,
    getMap: () => ({ nodes: map.nodes.map((n) => ({ ...n })) }),
    flushSave: () => (dirty ? persistNow() : Promise.resolve()),
    fit: fitToView,
  };
}
