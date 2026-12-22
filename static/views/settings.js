/**
 * Appearance & Layout Settings view — themes, fonts, card style, mode & minimalism.
 */

import { el } from "../helpers/dom.js";
import {
  ALL_SECTIONS,
  CARD_STYLES,
  FONT_STYLES,
  TEXT_SIZES,
  THEMES,
  loadPreferences,
  resetPreferences,
  resolveEffectiveMode,
  updatePreferences,
} from "../core/preferences.js";

export function renderSettingsView(root, { showBanner }) {
  const render = () => {
    const prefs = loadPreferences();
    const effectiveMode = resolveEffectiveMode(prefs.mode);

    // Theme Cards
    const themeGrid = el("div", { className: "theme-grid" });
    for (const theme of THEMES) {
      const selected = prefs.theme === theme.id;
      const swatchColor = effectiveMode === "dark" ? theme.swatchDark : theme.swatchLight;
      themeGrid.appendChild(
        el(
          "button",
          {
            type: "button",
            className: `theme-option${selected ? " is-selected" : ""}`,
            onClick: () => {
              updatePreferences({ theme: theme.id });
              render();
            },
          },
          [
            el("span", {
              className: "theme-swatch",
              style: `background: ${swatchColor};`,
              "aria-hidden": "true",
            }),
            el("span", { className: "theme-option-text" }, [
              el("strong", { textContent: theme.label }),
              el("span", { className: "hint-text", textContent: theme.description }),
            ]),
          ]
        )
      );
    }

    const themeCard = el("section", { className: "card" }, [
      el("h2", { className: "section-title", textContent: "Theme" }),
      el("p", {
        className: "section-meta hint-text",
        style: "margin-bottom: 14px;",
        textContent: "Choose a palette tuned for both light and dark surfaces.",
      }),
      themeGrid,
    ]);

    // Mode Selector
    const modeButtons = el("div", { className: "segmented-row" });
    for (const item of [
      { id: "system", label: "Match System" },
      { id: "light", label: "Light" },
      { id: "dark", label: "Dark" },
    ]) {
      modeButtons.appendChild(
        el("button", {
          type: "button",
          className: `filter-pill${prefs.mode === item.id ? " is-active" : ""}`,
          textContent: item.label,
          onClick: () => {
            updatePreferences({ mode: item.id });
            render();
          },
        })
      );
    }

    const modeCard = el("section", { className: "card" }, [
      el("div", { className: "section-header", style: "margin-bottom: 0;" }, [
        el("div", {}, [
          el("h3", { className: "section-title", textContent: "Appearance Mode" }),
          el("p", {
            className: "section-meta hint-text",
            textContent:
              prefs.mode === "system"
                ? `Matching device preference (currently ${effectiveMode}).`
                : `Locked to ${effectiveMode} mode.`,
          }),
        ]),
        modeButtons,
      ]),
    ]);

    // Typography & Surface Style
    const fontGrid = el("div", { className: "theme-grid" });
    for (const font of FONT_STYLES) {
      fontGrid.appendChild(
        el(
          "button",
          {
            type: "button",
            className: `theme-option${prefs.font === font.id ? " is-selected" : ""}`,
            style: `font-family: ${font.stack};`,
            onClick: () => {
              updatePreferences({ font: font.id });
              render();
            },
          },
          [
            el("span", { className: "font-preview-glyph", textContent: "Aa" }),
            el("span", { className: "theme-option-text" }, [
              el("strong", { textContent: font.label }),
              el("span", { className: "hint-text", textContent: font.sample }),
            ]),
          ]
        )
      );
    }

    const sizeRow = el("div", { className: "segmented-row" });
    for (const s of TEXT_SIZES) {
      sizeRow.appendChild(
        el("button", {
          type: "button",
          className: `filter-pill${prefs.textSize === s.id ? " is-active" : ""}`,
          textContent: s.label,
          onClick: () => {
            updatePreferences({ textSize: s.id });
            render();
          },
        })
      );
    }

    const cardStyleRow = el("div", { className: "segmented-row" });
    for (const c of CARD_STYLES) {
      cardStyleRow.appendChild(
        el("button", {
          type: "button",
          className: `filter-pill${prefs.cardStyle === c.id ? " is-active" : ""}`,
          textContent: c.label,
          onClick: () => {
            updatePreferences({ cardStyle: c.id });
            render();
          },
        })
      );
    }

    const typographyCard = el("section", { className: "card" }, [
      el("h3", { className: "section-title", style: "margin-bottom: 12px;", textContent: "Typography & Surface" }),
      fontGrid,
      el("div", { className: "pref-list", style: "margin-top: 12px;" }, [
        el("div", { className: "pref-row" }, [
          el("span", { className: "field-label", textContent: "Text Size" }),
          sizeRow,
        ]),
        el("div", { className: "pref-row" }, [
          el("span", { className: "field-label", textContent: "Card Style" }),
          cardStyleRow,
        ]),
      ]),
    ]);

    // Minimalism Toggles (ON/OFF pill switches)
    const makeSwitch = (checked, onToggle, labelText) => {
      let state = Boolean(checked);
      const btn = el(
        "button",
        {
          type: "button",
          role: "switch",
          "aria-checked": String(state),
          "aria-label": labelText,
          className: `switch-btn${state ? " is-on" : ""}`,
          onClick: () => {
            const next = !state;
            const accepted = onToggle(next);
            if (accepted === false) return;
            state = next;
            btn.classList.toggle("is-on", state);
            btn.setAttribute("aria-checked", String(state));
          },
        },
        [el("span", { className: "switch-thumb", "aria-hidden": "true" })]
      );
      return btn;
    };

    const makeToggle = (label, hint, checked, onChange) =>
      el("div", { className: "pref-row" }, [
        el("span", { className: "pref-row-text" }, [
          el("span", { className: "field-label", textContent: label }),
          el("span", { className: "section-meta hint-text", textContent: hint }),
        ]),
        makeSwitch(checked, onChange, label),
      ]);

    const minimalCard = el("section", { className: "card" }, [
      el("h3", { className: "section-title", style: "margin-bottom: 10px;", textContent: "Minimalism & Interface" }),
      el("div", { className: "pref-list" }, [
        makeToggle(
          "Show icons",
          "Turn off for a pure text-only classic layout.",
          prefs.showIcons,
          (val) => updatePreferences({ showIcons: val })
        ),
        makeToggle(
          "Show subtitles & hints",
          "Hide helper descriptions beneath headings and labels.",
          prefs.showHints,
          (val) => updatePreferences({ showHints: val })
        ),
        makeToggle(
          "Collapse sidebar",
          "Keep the side navigation tucked away until toggled.",
          prefs.sidebarCollapsed,
          (val) => updatePreferences({ sidebarCollapsed: val })
        ),
      ]),
    ]);

    // Visible Sections Switches
    const sectionList = el("div", { className: "pref-grid" });
    for (const sec of ALL_SECTIONS) {
      const isVisible = !prefs.hiddenSections.includes(sec.id);
      const sw = makeSwitch(
        isVisible,
        (nextVisible) => {
          const current = loadPreferences();
          const hidden = new Set(current.hiddenSections);
          if (nextVisible) {
            hidden.delete(sec.id);
          } else {
            if (hidden.size + 1 >= ALL_SECTIONS.length) {
              showBanner("At least one section must stay visible.", "info");
              return false;
            }
            hidden.add(sec.id);
          }
          updatePreferences({ hiddenSections: [...hidden] });
          return true;
        },
        `Show ${sec.label}`
      );
      sectionList.appendChild(
        el("div", { className: "pref-check pref-check-switch" }, [
          el("span", { textContent: sec.label }),
          sw,
        ])
      );
    }

    const sectionsCard = el("section", { className: "card" }, [
      el("h3", { className: "section-title", textContent: "Visible Sections" }),
      el("p", {
        className: "section-meta hint-text",
        style: "margin-bottom: 12px;",
        textContent: "Hide sections you don't use daily. You can bring them back here anytime.",
      }),
      sectionList,
      el("div", { className: "actions-row" }, [
        el("button", {
          type: "button",
          className: "btn btn-sm",
          textContent: "Reset Appearance to Default",
          onClick: () => {
            resetPreferences();
            showBanner("Appearance reset to Classic defaults.", "success");
            render();
          },
        }),
      ]),
    ]);

    root.replaceChildren(themeCard, modeCard, typographyCard, minimalCard, sectionsCard);
  };

  render();
}
