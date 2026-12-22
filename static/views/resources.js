/**
 * Notes, Sub-sections, Sources & File Attachments view for Delta.
 */

import {
  createGoalSection,
  createGoalSource,
  deleteGoalAttachment,
  deleteGoalSection,
  deleteGoalSource,
  fetchAttachmentBlob,
  fetchGoalResources,
  fetchGoals,
  renameGoalSection,
  saveGoalMindMap,
  saveGoalNotes,
  uploadGoalAttachment,
} from "../core/api.js";
import { capitalize, el } from "../helpers/dom.js";
import { createMindMapEditor } from "../helpers/mindmap.js";

const SOURCE_TYPES = ["article", "video", "book", "course", "other"];

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function findBreadcrumb(sections, targetId, trail = []) {
  for (const sec of sections || []) {
    const nextTrail = [...trail, sec];
    if (sec.id === targetId) return nextTrail;
    const found = findBreadcrumb(sec.children, targetId, nextTrail);
    if (found) return found;
  }
  return null;
}

function openImagePreview(filename, blob) {
  const url = URL.createObjectURL(blob);
  const close = () => {
    URL.revokeObjectURL(url);
    overlay.remove();
  };
  const overlay = el(
    "div",
    {
      className: "modal-overlay",
      onClick: (event) => {
        if (event.target === overlay) close();
      },
    },
    [
      el("div", { className: "modal-card modal-wide", role: "dialog", "aria-modal": "true" }, [
        el("div", { className: "section-header" }, [
          el("strong", { textContent: filename }),
          el("button", { type: "button", className: "btn btn-sm", textContent: "Close", onClick: close }),
        ]),
        el("img", { src: url, alt: filename, className: "preview-image" }),
      ]),
    ]
  );
  document.body.appendChild(overlay);
}

export async function renderResourcesView(
  root,
  { showBanner, navigateTo, params = {}, refreshNotesTree }
) {
  root.replaceChildren(el("div", { className: "card", textContent: "Loading notes..." }));

  const { goals } = await fetchGoals("all");
  if (goals.length === 0) {
    root.replaceChildren(
      el("section", { className: "card" }, [
        el("h2", { className: "section-title", textContent: "Notes & Files" }),
        el("div", { className: "empty-state", style: "margin-top: 12px;" }, [
          el("p", { textContent: "Create a goal or skill first to organize notes, sub-sections, sources, and files." }),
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

  let selectedGoalId = params.goalId && goals.some((g) => g.id === params.goalId) ? params.goalId : goals[0].id;
  let selectedSectionId = params.sectionId || null;
  let resourcesExpanded = false;
  let mindMapExpanded = false;
  let sourcesExpanded = true;
  let filesExpanded = true;

  const loadSelected = async () => {
    let data;
    try {
      data = await fetchGoalResources(selectedGoalId, selectedSectionId);
    } catch {
      selectedSectionId = null;
      data = await fetchGoalResources(selectedGoalId, null);
    }

    const breadcrumbTrail = selectedSectionId
      ? findBreadcrumb(data.sections, selectedSectionId) || []
      : [];

    const crumbs = el("div", { className: "breadcrumb" });
    crumbs.appendChild(
      el("button", {
        type: "button",
        className: `crumb-btn${!selectedSectionId ? " is-current" : ""}`,
        textContent: data.goal.title,
        onClick: () => {
          selectedSectionId = null;
          loadSelected();
        },
      })
    );
    for (const sec of breadcrumbTrail) {
      crumbs.appendChild(el("span", { className: "crumb-sep", textContent: "/" }));
      crumbs.appendChild(
        el("button", {
          type: "button",
          className: `crumb-btn${sec.id === selectedSectionId ? " is-current" : ""}`,
          textContent: sec.title,
          onClick: () => {
            selectedSectionId = sec.id;
            loadSelected();
          },
        })
      );
    }

    const pageTitle = selectedSectionId ? data.section_title : data.goal.title;

    // Header actions for sub-section creation/rename/delete
    const headerButtons = el("div", { className: "header-actions" });
    headerButtons.appendChild(
      el("button", {
        type: "button",
        className: "btn btn-sm",
        textContent: "+ Sub-section",
        onClick: async () => {
          const title = window.prompt(
            selectedSectionId ? `New sub-section inside "${pageTitle}":` : `New sub-section under "${data.goal.title}":`
          );
          if (!title || !title.trim()) return;
          try {
            const { section } = await createGoalSection(selectedGoalId, {
              title: title.trim(),
              parentSectionId: selectedSectionId,
            });
            showBanner(`Created sub-section "${section.title}".`, "success");
            selectedSectionId = section.id;
            if (refreshNotesTree) await refreshNotesTree();
            await loadSelected();
          } catch (err) {
            showBanner(err.message, "error");
          }
        },
      })
    );

    if (selectedSectionId) {
      headerButtons.appendChild(
        el("button", {
          type: "button",
          className: "btn btn-sm",
          textContent: "Rename",
          onClick: async () => {
            const nextTitle = window.prompt("Rename sub-section:", pageTitle);
            if (!nextTitle || !nextTitle.trim()) return;
            try {
              await renameGoalSection(selectedGoalId, selectedSectionId, nextTitle.trim());
              showBanner(`Renamed to "${nextTitle.trim()}".`, "success");
              if (refreshNotesTree) await refreshNotesTree();
              await loadSelected();
            } catch (err) {
              showBanner(err.message, "error");
            }
          },
        })
      );
      headerButtons.appendChild(
        el("button", {
          type: "button",
          className: "btn btn-sm",
          textContent: "Delete Section",
          onClick: async () => {
            if (!window.confirm(`Delete "${pageTitle}" and any nested sub-sections/files?`)) return;
            try {
              await deleteGoalSection(selectedGoalId, selectedSectionId);
              selectedSectionId = null;
              showBanner("Sub-section deleted.", "success");
              if (refreshNotesTree) await refreshNotesTree();
              await loadSelected();
            } catch (err) {
              showBanner(err.message, "error");
            }
          },
        })
      );
    }

    // Sub-sections quick list (for easy touch navigation even when sidebar is hidden)
    const activeChildren = selectedSectionId
      ? (breadcrumbTrail[breadcrumbTrail.length - 1]?.children || [])
      : data.sections;

    const goalPicker = el("select", {
      id: "resources-goal-select",
      "aria-label": "Select goal",
      onChange: () => {
        selectedGoalId = goalPicker.value;
        selectedSectionId = null;
        loadSelected();
      },
    });
    for (const g of goals) {
      const opt = el("option", { value: g.id, textContent: g.title });
      if (g.id === selectedGoalId) opt.selected = true;
      goalPicker.appendChild(opt);
    }

    const headCard = el("section", { className: "card" }, [
      el("div", { className: "section-header" }, [
        el("div", {}, [
          crumbs,
          el("h2", { className: "section-title", style: "margin-top: 4px;", textContent: pageTitle }),
        ]),
        el("div", { className: "header-actions" }, [goalPicker, headerButtons]),
      ]),
      activeChildren.length > 0
        ? el(
            "div",
            { className: "subsection-chips" },
            activeChildren.map((child) =>
              el("button", {
                type: "button",
                className: "filter-pill",
                textContent: child.title,
                onClick: () => {
                  selectedSectionId = child.id;
                  loadSelected();
                },
              })
            )
          )
        : null,
    ]);

    // Study Notes Editor
    const notesArea = el("textarea", {
      id: "goal-study-notes",
      className: "notes-editor",
      placeholder: "Write notes, outlines, takeaways, or practice cues...",
    });
    notesArea.value = data.notes || "";

    const saveNotesBtn = el("button", {
      type: "button",
      className: "btn btn-primary",
      textContent: "Save Notes",
      onClick: async () => {
        saveNotesBtn.disabled = true;
        try {
          await saveGoalNotes(selectedGoalId, notesArea.value, selectedSectionId);
          showBanner(`Saved notes for "${pageTitle}".`, "success");
        } catch (err) {
          showBanner(err.message, "error");
        } finally {
          saveNotesBtn.disabled = false;
        }
      },
    });

    const notesCard = el("section", { className: "card" }, [
      el("div", { className: "section-header" }, [
        el("h3", { className: "section-title", textContent: "Notes" }),
        saveNotesBtn,
      ]),
      notesArea,
    ]);

    // Attachments (Docs, PPT, Photos, etc.)
    const fileInput = el("input", {
      type: "file",
      multiple: true,
      hidden: true,
    });

    const handleFiles = async (fileList) => {
      const files = Array.from(fileList || []);
      if (files.length === 0) return;
      let uploaded = 0;
      for (const file of files) {
        try {
          await uploadGoalAttachment(selectedGoalId, file, selectedSectionId);
          uploaded += 1;
        } catch (err) {
          showBanner(`Failed to upload "${file.name}": ${err.message}`, "error");
        }
      }
      if (uploaded > 0) {
        showBanner(`Uploaded ${uploaded} file(s).`, "success");
        await loadSelected();
      }
    };

    fileInput.addEventListener("change", () => handleFiles(fileInput.files));

    const dropZone = el(
      "div",
      {
        className: "drop-zone",
        onClick: () => fileInput.click(),
        onDragover: (event) => {
          event.preventDefault();
          dropZone.classList.add("is-dragover");
        },
        onDragleave: () => dropZone.classList.remove("is-dragover"),
        onDrop: (event) => {
          event.preventDefault();
          dropZone.classList.remove("is-dragover");
          handleFiles(event.dataTransfer?.files);
        },
      },
      [
        el("strong", { textContent: "Add Docs, Presentations, Photos, or Files" }),
        el("span", {
          className: "section-meta hint-text",
          textContent: "Click to choose files or drag & drop here (PDF, DOC/DOCX, PPT/PPTX, XLS, PNG/JPG, TXT, etc. — up to 25 MB each).",
        }),
        fileInput,
      ]
    );

    const attList = el("div", { className: "goal-list", style: "margin-top: 12px;" });
    const attachments = data.attachments || [];
    if (attachments.length === 0) {
      attList.appendChild(
        el("div", { className: "empty-state" }, [
          el("p", { textContent: "No files attached yet." }),
        ])
      );
    } else {
      for (const att of attachments) {
        const isImage = att.category === "image" && !att.filename.toLowerCase().endsWith(".svg");
        const isPdf = att.filename.toLowerCase().endsWith(".pdf");

        const openBtn = el("button", {
          type: "button",
          className: "btn btn-sm",
          textContent: isImage ? "Preview" : isPdf ? "Open" : "Download",
          onClick: async () => {
            try {
              const blob = await fetchAttachmentBlob(att.id, { download: !isImage && !isPdf });
              if (isImage) {
                openImagePreview(att.filename, blob);
                return;
              }
              const blobUrl = URL.createObjectURL(blob);
              if (isPdf) {
                window.open(blobUrl, "_blank", "noopener,noreferrer");
                setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
              } else {
                const a = document.createElement("a");
                a.href = blobUrl;
                a.download = att.filename;
                document.body.appendChild(a);
                a.click();
                a.remove();
                setTimeout(() => URL.revokeObjectURL(blobUrl), 5_000);
              }
            } catch (err) {
              showBanner(err.message, "error");
            }
          },
        });

        const dlBtn =
          isImage || isPdf
            ? el("button", {
                type: "button",
                className: "btn btn-sm",
                textContent: "Download",
                onClick: async () => {
                  try {
                    const blob = await fetchAttachmentBlob(att.id, { download: true });
                    const blobUrl = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = blobUrl;
                    a.download = att.filename;
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    setTimeout(() => URL.revokeObjectURL(blobUrl), 5_000);
                  } catch (err) {
                    showBanner(err.message, "error");
                  }
                },
              })
            : null;

        attList.appendChild(
          el("article", { className: "goal-card" }, [
            el("div", { className: "goal-top", style: "margin-bottom: 0;" }, [
              el("div", { className: "goal-heading" }, [
                el("span", { className: "goal-title", textContent: att.filename }),
                el("span", { className: "badge badge-neutral", textContent: capitalize(att.category) }),
                el("span", { className: "section-meta", textContent: `${formatBytes(att.size_bytes)} · ${att.uploaded_at}` }),
              ]),
              el("div", { className: "header-actions" }, [
                openBtn,
                dlBtn,
                el("button", {
                  type: "button",
                  className: "btn btn-sm",
                  textContent: "Remove",
                  onClick: async () => {
                    try {
                      await deleteGoalAttachment(selectedGoalId, att.id, selectedSectionId);
                      showBanner(`Removed "${att.filename}".`, "success");
                      await loadSelected();
                    } catch (err) {
                      showBanner(err.message, "error");
                    }
                  },
                }),
              ]),
            ]),
          ])
        );
      }
    }

    // Sources & Links (merged with Files & Attachments in one collapsible panel)
    const srcTitle = el("input", { type: "text", id: "source-title", placeholder: "Source title", required: true });
    const srcUrl = el("input", { type: "text", id: "source-url", placeholder: "https://... (optional)" });
    const srcType = el("select", { id: "source-type" });
    for (const t of SOURCE_TYPES) {
      srcType.appendChild(el("option", { value: t, textContent: capitalize(t) }));
    }
    const srcNotes = el("input", { type: "text", id: "source-notes", placeholder: "Short note (optional)" });
    const addSrcBtn = el("button", { type: "submit", className: "btn btn-primary", textContent: "Add Source" });

    const addSourceForm = el(
      "form",
      {
        onSubmit: async (event) => {
          event.preventDefault();
          addSrcBtn.disabled = true;
          try {
            await createGoalSource(
              selectedGoalId,
              {
                title: srcTitle.value,
                url: srcUrl.value,
                source_type: srcType.value,
                notes: srcNotes.value,
              },
              selectedSectionId
            );
            showBanner(`Added source "${srcTitle.value.trim()}".`, "success");
            await loadSelected();
          } catch (err) {
            showBanner(err.message, "error");
            addSrcBtn.disabled = false;
          }
        },
      },
      [
        el("div", { className: "form-grid" }, [
          el("div", { className: "field" }, [
            el("label", { className: "field-label", for: "source-title", textContent: "Title (required)" }),
            srcTitle,
          ]),
          el("div", { className: "field" }, [
            el("label", { className: "field-label", for: "source-type", textContent: "Type" }),
            srcType,
          ]),
          el("div", { className: "field" }, [
            el("label", { className: "field-label", for: "source-url", textContent: "URL" }),
            srcUrl,
          ]),
          el("div", { className: "field" }, [
            el("label", { className: "field-label", for: "source-notes", textContent: "Note" }),
            srcNotes,
          ]),
        ]),
        el("div", { className: "actions-row" }, [addSrcBtn]),
      ]
    );

    const sourcesList = el("div", { className: "goal-list", style: "margin-top: 12px;" });
    if ((data.sources || []).length === 0) {
      sourcesList.appendChild(
        el("div", { className: "empty-state" }, [
          el("p", { textContent: "No web sources or book references added yet." }),
        ])
      );
    } else {
      for (const src of data.sources) {
        const titleEl = src.url
          ? el("a", {
              href: src.url,
              target: "_blank",
              rel: "noopener noreferrer",
              className: "source-link",
              textContent: src.title,
            })
          : el("span", { className: "goal-title", textContent: src.title });

        sourcesList.appendChild(
          el("article", { className: "goal-card" }, [
            el("div", { className: "goal-top" }, [
              el("div", { className: "goal-heading" }, [
                titleEl,
                el("span", { className: "badge badge-neutral", textContent: capitalize(src.source_type) }),
              ]),
              el("button", {
                type: "button",
                className: "btn btn-sm",
                textContent: "Remove",
                onClick: async () => {
                  try {
                    await deleteGoalSource(selectedGoalId, src.id, selectedSectionId);
                    showBanner(`Removed "${src.title}".`, "success");
                    await loadSelected();
                  } catch (err) {
                    showBanner(err.message, "error");
                  }
                },
              }),
            ]),
            src.notes ? el("p", { className: "reflection-text", textContent: src.notes }) : null,
            src.url ? el("p", { className: "section-meta hint-text", textContent: src.url }) : null,
          ])
        );
      }
    }

    const totalResources = attachments.length + (data.sources || []).length;
    const resourcesSummaryLabel =
      totalResources > 0
        ? `Sources & Attachments (${totalResources})`
        : "Sources & Attachments";

    const chevronEl = el("span", {
      className: `collapse-chevron${resourcesExpanded ? " is-open" : ""}`,
      "aria-hidden": "true",
      textContent: "▾",
    });

    const makeSubCollapsible = (headingText, children, isOpen, onToggle) => {
      const subChevron = el("span", {
        className: `collapse-chevron${isOpen ? " is-open" : ""}`,
        "aria-hidden": "true",
        textContent: "▾",
      });
      const subInner = el("div", { className: "collapse-inner merged-subbody" }, children);
      const subPanel = el("div", { className: `collapse-panel${isOpen ? " is-open" : ""}` }, [subInner]);
      const subBtn = el(
        "button",
        {
          type: "button",
          className: "merged-subtoggle",
          "aria-expanded": String(isOpen),
          onClick: () => {
            const next = onToggle();
            subPanel.classList.toggle("is-open", next);
            subPanel.setAttribute("aria-hidden", String(!next));
            subChevron.classList.toggle("is-open", next);
            subBtn.setAttribute("aria-expanded", String(next));
          },
        },
        [el("span", { className: "merged-heading", textContent: headingText }), subChevron]
      );
      subPanel.setAttribute("aria-hidden", String(!isOpen));
      return el("div", { className: "merged-subsection" }, [subBtn, subPanel]);
    };

    const mergedBody = el("div", { className: "collapse-inner collapsible-body" }, [
      makeSubCollapsible(
        `Links & Sources (${(data.sources || []).length})`,
        [addSourceForm, sourcesList],
        sourcesExpanded,
        () => {
          sourcesExpanded = !sourcesExpanded;
          return sourcesExpanded;
        }
      ),
      makeSubCollapsible(
        `Files & Attachments (${attachments.length})`,
        [dropZone, attList],
        filesExpanded,
        () => {
          filesExpanded = !filesExpanded;
          return filesExpanded;
        }
      ),
    ]);

    const mergedPanel = el(
      "div",
      {
        className: `collapse-panel${resourcesExpanded ? " is-open" : ""}`,
        "aria-hidden": String(!resourcesExpanded),
      },
      [mergedBody]
    );

    const toggleHeader = el(
      "button",
      {
        type: "button",
        className: "collapsible-summary",
        "aria-expanded": String(resourcesExpanded),
        onClick: () => {
          resourcesExpanded = !resourcesExpanded;
          mergedPanel.classList.toggle("is-open", resourcesExpanded);
          mergedPanel.setAttribute("aria-hidden", String(!resourcesExpanded));
          chevronEl.classList.toggle("is-open", resourcesExpanded);
          toggleHeader.setAttribute("aria-expanded", String(resourcesExpanded));
        },
      },
      [
        el("span", { className: "section-title", textContent: resourcesSummaryLabel }),
        chevronEl,
      ]
    );

    const mergedResourcesCard = el("section", { className: "card collapsible-card" }, [
      toggleHeader,
      mergedPanel,
    ]);

    const mapNodeCount = Math.max(0, (data.mind_map?.nodes?.length || 1) - 1);
    const mapSummaryLabel =
      mapNodeCount > 0 ? `Mind-Map Planner (${mapNodeCount})` : "Mind-Map Planner";
    const mapChevron = el("span", {
      className: `collapse-chevron${mindMapExpanded ? " is-open" : ""}`,
      "aria-hidden": "true",
      textContent: "▾",
    });

    const mindMapEditor = createMindMapEditor({
      initialMap: data.mind_map,
      rootTitle: pageTitle,
      showDoneToggle: true,
      height: 430,
      templates: [
        {
          label: "+ Day Plan",
          apply: (add) => {
            const day = add(null, "Tomorrow's Plan", { color: "emerald" });
            add(day.id, "Morning Focus", { color: "emerald" });
            add(day.id, "Afternoon Session", { color: "gold" });
            add(day.id, "Evening Review", { color: "violet" });
          },
        },
        {
          label: "+ Journey Roadmap",
          apply: (add) => {
            const r = add(null, "Learning Journey", { color: "accent" });
            add(r.id, "1. Foundations", { color: "emerald" });
            add(r.id, "2. Guided Practice", { color: "gold" });
            add(r.id, "3. Build / Apply", { color: "crimson" });
            add(r.id, "4. Mastery & Review", { color: "violet" });
          },
        },
      ],
      onSave: async (updatedMap) => {
        await saveGoalMindMap(selectedGoalId, updatedMap, selectedSectionId);
      },
    });

    const mapBody = el("div", { className: "collapse-inner collapsible-body" }, [
      el("div", { style: "padding-top: 12px;" }, [mindMapEditor.element]),
    ]);
    const mapPanel = el(
      "div",
      {
        className: `collapse-panel${mindMapExpanded ? " is-open" : ""}`,
        "aria-hidden": String(!mindMapExpanded),
      },
      [mapBody]
    );
    const mapToggleHeader = el(
      "button",
      {
        type: "button",
        className: "collapsible-summary",
        "aria-expanded": String(mindMapExpanded),
        onClick: () => {
          mindMapExpanded = !mindMapExpanded;
          mapPanel.classList.toggle("is-open", mindMapExpanded);
          mapPanel.setAttribute("aria-hidden", String(!mindMapExpanded));
          mapChevron.classList.toggle("is-open", mindMapExpanded);
          mapToggleHeader.setAttribute("aria-expanded", String(mindMapExpanded));
          if (mindMapExpanded) {
            requestAnimationFrame(() => mindMapEditor.fit());
          }
        },
      },
      [el("span", { className: "section-title", textContent: mapSummaryLabel }), mapChevron]
    );
    const mindMapCard = el("section", { className: "card collapsible-card" }, [
      mapToggleHeader,
      mapPanel,
    ]);

    root.replaceChildren(headCard, notesCard, mindMapCard, mergedResourcesCard);
  };

  await loadSelected();
}
