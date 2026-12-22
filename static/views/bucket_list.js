/**
 * Bucket List view with nested sub-divisions and interactive Mind-Map planner.
 */

import {
  createBucketItem,
  deleteBucketItem,
  fetchBucketList,
  updateBucketItem,
} from "../api.js";
import { el } from "../dom.js";
import { createMindMapEditor } from "../mindmap.js";

function nextMapNodeId(nodes) {
  let max = 0;
  const used = new Set();
  for (const n of nodes) {
    used.add(n.id);
    const m = /^n(\d+)$/.exec(n.id);
    if (m) max = Math.max(max, Number(m[1]));
  }
  let c = max + 1;
  while (used.has(`n${c}`)) c += 1;
  return `n${c}`;
}

export async function renderBucketListView(root, { showBanner }) {
  let activeFilter = "all";
  let focusedMapItemId = null;

  const renderMapView = async (item) => {
    const backBtn = el("button", {
      type: "button",
      className: "btn btn-sm",
      textContent: "← Back to Bucket List",
      onClick: async () => {
        await editor.flushSave().catch(() => {});
        focusedMapItemId = null;
        await renderListView();
      },
    });

    const editor = createMindMapEditor({
      initialMap: item.mind_map,
      rootTitle: item.title,
      showDoneToggle: true,
      height: 480,
      templates: [
        {
          label: "+ Approach Plan",
          apply: (add) => {
            add(null, "1. Research & Prep", { color: "violet" });
            add(null, "2. First Small Step", { color: "emerald" });
            add(null, "3. Key Milestones", { color: "gold" });
            add(null, "4. Budget / Resources", { color: "slate" });
          },
        },
      ],
      onSave: async (updatedMap) => {
        await updateBucketItem(item.id, { mind_map: updatedMap });
      },
    });

    const card = el("section", { className: "card" }, [
      el("div", { className: "section-header" }, [
        el("div", {}, [
          el("h2", { className: "section-title", textContent: item.title }),
          el("span", {
            className: "section-meta hint-text",
            textContent: "Drag nodes to arrange, click to edit/branch/color, or drag the canvas to pan. Changes sync back to sub-divisions.",
          }),
        ]),
        backBtn,
      ]),
      editor.element,
    ]);

    root.replaceChildren(card);
  };

  const renderListView = async () => {
    root.replaceChildren(el("div", { className: "card", textContent: "Loading bucket list..." }));
    const { items } = await fetchBucketList(activeFilter);

    if (focusedMapItemId) {
      const target = items.find((i) => i.id === focusedMapItemId);
      if (target) {
        await renderMapView(target);
        return;
      }
      focusedMapItemId = null;
    }

    // Add Item Form
    const titleInput = el("input", {
      type: "text",
      id: "bucket-title",
      placeholder: "e.g., Visit Japan, Run a Half Marathon, Build a Synth",
      required: true,
    });
    const categoryInput = el("input", {
      type: "text",
      id: "bucket-category",
      placeholder: "Category (optional, e.g., Travel)",
    });
    const noteInput = el("input", {
      type: "text",
      id: "bucket-note",
      placeholder: "Why this matters / quick note (optional)",
    });
    const addBtn = el("button", { type: "submit", className: "btn btn-primary", textContent: "Add Item" });

    const addCard = el("section", { className: "card" }, [
      el("h2", { className: "section-title", style: "margin-bottom: 12px;", textContent: "Add to Bucket List" }),
      el(
        "form",
        {
          onSubmit: async (event) => {
            event.preventDefault();
            addBtn.disabled = true;
            try {
              await createBucketItem({
                title: titleInput.value,
                category: categoryInput.value,
                note: noteInput.value,
              });
              showBanner(`Added "${titleInput.value.trim()}" to Bucket List.`, "success");
              await renderListView();
            } catch (err) {
              showBanner(err.message, "error");
              addBtn.disabled = false;
            }
          },
        },
        [
          el("div", { className: "form-grid" }, [
            el("div", { className: "field" }, [
              el("label", { className: "field-label", for: "bucket-title", textContent: "Title (required)" }),
              titleInput,
            ]),
            el("div", { className: "field" }, [
              el("label", { className: "field-label", for: "bucket-category", textContent: "Category" }),
              categoryInput,
            ]),
            el("div", { className: "field" }, [
              el("label", { className: "field-label", for: "bucket-note", textContent: "Note" }),
              noteInput,
            ]),
          ]),
          el("div", { className: "actions-row" }, [addBtn]),
        ]
      ),
    ]);

    // Filter Pills
    const filterRow = el("div", { className: "status-pills" });
    for (const f of [
      { id: "all", label: "All" },
      { id: "todo", label: "To Do" },
      { id: "done", label: "Done" },
    ]) {
      filterRow.appendChild(
        el("button", {
          type: "button",
          className: `filter-pill${activeFilter === f.id ? " is-active" : ""}`,
          textContent: f.label,
          onClick: () => {
            activeFilter = f.id;
            renderListView();
          },
        })
      );
    }

    const listEl = el("div", { className: "goal-list" });
    if (items.length === 0) {
      listEl.appendChild(
        el("div", { className: "empty-state" }, [
          el("p", {
            textContent:
              activeFilter === "all"
                ? "Your bucket list is empty. Add your first big goal or dream above."
                : `No ${activeFilter === "todo" ? "pending" : "completed"} bucket list items.`,
          }),
        ])
      );
    } else {
      for (const item of items) {
        const doneBox = el("input", { type: "checkbox" });
        doneBox.checked = Boolean(item.done);
        doneBox.addEventListener("change", async () => {
          try {
            await updateBucketItem(item.id, { done: doneBox.checked });
            await renderListView();
          } catch (err) {
            showBanner(err.message, "error");
          }
        });

        // Sub-divisions directly backed by non-root mind_map nodes
        const nodes = item.mind_map?.nodes || [];
        const rootNode = nodes.find((n) => n.parent_id === null) || nodes[0];
        const subNodes = nodes.filter((n) => n.parent_id !== null);

        const subList = el("div", { className: "subdiv-list" });
        for (const sub of subNodes) {
          const subCheck = el("input", { type: "checkbox" });
          subCheck.checked = Boolean(sub.done);
          subCheck.addEventListener("change", async () => {
            sub.done = subCheck.checked;
            try {
              await updateBucketItem(item.id, { mind_map: { nodes } });
              await renderListView();
            } catch (err) {
              showBanner(err.message, "error");
            }
          });

          subList.appendChild(
            el("div", { className: `subdiv-row${sub.done ? " is-done" : ""}` }, [
              el("label", { className: "subdiv-label" }, [subCheck, el("span", { textContent: sub.title })]),
              el("button", {
                type: "button",
                className: "icon-btn subdiv-del-btn",
                title: "Remove sub-division",
                textContent: "×",
                onClick: async () => {
                  const toRemove = new Set([sub.id]);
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
                  const nextNodes = nodes.filter((n) => !toRemove.has(n.id));
                  try {
                    await updateBucketItem(item.id, { mind_map: { nodes: nextNodes } });
                    await renderListView();
                  } catch (err) {
                    showBanner(err.message, "error");
                  }
                },
              }),
            ])
          );
        }

        const quickSubInput = el("input", {
          type: "text",
          className: "subdiv-input",
          placeholder: "Add sub-division / step...",
        });
        const quickSubForm = el(
          "form",
          {
            className: "subdiv-add-form",
            onSubmit: async (event) => {
              event.preventDefault();
              const label = quickSubInput.value.trim();
              if (!label || !rootNode) return;
              const nextNodes = [
                ...nodes,
                {
                  id: nextMapNodeId(nodes),
                  parent_id: rootNode.id,
                  title: label,
                  note: "",
                  done: false,
                  color: "accent",
                  x: 0,
                  y: 0,
                },
              ];
              try {
                await updateBucketItem(item.id, { mind_map: { nodes: nextNodes } });
                await renderListView();
              } catch (err) {
                showBanner(err.message, "error");
              }
            },
          },
          [
            quickSubInput,
            el("button", { type: "submit", className: "btn btn-sm", textContent: "+ Step" }),
          ]
        );

        listEl.appendChild(
          el("article", { className: `goal-card${item.done ? " bucket-is-done" : ""}` }, [
            el("div", { className: "goal-top" }, [
              el("div", { className: "goal-heading" }, [
                doneBox,
                el("h3", { className: "goal-title", textContent: item.title }),
                item.category
                  ? el("span", { className: "badge badge-neutral", textContent: item.category })
                  : null,
                item.sub_total_count > 0
                  ? el("span", {
                      className: "badge badge-active",
                      textContent: `${item.sub_done_count}/${item.sub_total_count} steps`,
                    })
                  : null,
              ]),
              el("div", { className: "header-actions" }, [
                el("button", {
                  type: "button",
                  className: "btn btn-sm btn-primary",
                  textContent: "Mind-Map",
                  onClick: () => {
                    focusedMapItemId = item.id;
                    renderMapView(item);
                  },
                }),
                el("button", {
                  type: "button",
                  className: "btn btn-sm",
                  textContent: "Delete",
                  onClick: async () => {
                    if (!window.confirm(`Delete "${item.title}"?`)) return;
                    try {
                      await deleteBucketItem(item.id);
                      showBanner("Removed bucket list item.", "success");
                      await renderListView();
                    } catch (err) {
                      showBanner(err.message, "error");
                    }
                  },
                }),
              ]),
            ]),
            item.note ? el("p", { className: "reflection-text", style: "margin-bottom: 10px;", textContent: item.note }) : null,
            subNodes.length > 0 ? subList : null,
            quickSubForm,
          ])
        );
      }
    }

    const listCard = el("section", { className: "card" }, [
      el("div", { className: "section-header" }, [
        el("h2", { className: "section-title", textContent: "Bucket List" }),
        filterRow,
      ]),
      listEl,
    ]);

    root.replaceChildren(addCard, listCard);
  };

  await renderListView();
}
