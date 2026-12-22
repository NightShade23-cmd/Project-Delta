/**
 * Local Account Sign In / Create Account view for Delta V2.
 */

import {
  enterOfflineMode,
  getServerBaseUrl,
  loginAccount,
  registerAccount,
  setServerBaseUrl,
} from "../core/api.js";
import { el } from "../helpers/dom.js";

export function renderAuthView(root, { hasUsers, hasLegacyData, isOffline, onAuthenticated, showBanner }) {
  let mode = hasUsers ? "login" : "register";

  const renderForm = () => {
    const isRegister = mode === "register";

    const usernameInput = el("input", {
      type: "text",
      id: "auth-username",
      placeholder: "Choose a username",
      autocomplete: "username",
      required: true,
    });
    const displayNameInput = el("input", {
      type: "text",
      id: "auth-display-name",
      placeholder: "Your name (optional)",
      autocomplete: "name",
    });
    const passwordInput = el("input", {
      type: "password",
      id: "auth-password",
      placeholder: isRegister ? "At least 6 characters" : "Enter your password",
      autocomplete: isRegister ? "new-password" : "current-password",
      required: true,
    });

    const submitBtn = el("button", {
      type: "submit",
      className: "btn btn-primary",
      style: "width: 100%;",
      textContent: isRegister ? "Create Account" : "Sign In",
    });

    const form = el("form", {
      onSubmit: async (event) => {
        event.preventDefault();
        submitBtn.disabled = true;
        try {
          let result;
          if (isRegister) {
            result = await registerAccount({
              username: usernameInput.value,
              displayName: displayNameInput.value,
              password: passwordInput.value,
            });
            if (result.migrated_legacy) {
              showBanner(
                `Welcome, ${result.user.display_name}! Your existing delta_data.json goals and logs were imported.`,
                "success"
              );
            } else {
              showBanner(`Account created. Welcome, ${result.user.display_name}!`, "success");
            }
          } else {
            result = await loginAccount({
              username: usernameInput.value,
              password: passwordInput.value,
            });
            showBanner(`Signed in as ${result.user.display_name}.`, "success");
          }
          await onAuthenticated(result.user);
        } catch (err) {
          showBanner(err.message, "error");
          submitBtn.disabled = false;
        }
      },
    });

    form.appendChild(
      el("div", { className: "field" }, [
        el("label", { className: "field-label", for: "auth-username", textContent: "Username" }),
        usernameInput,
      ])
    );
    if (isRegister) {
      form.appendChild(
        el("div", { className: "field" }, [
          el("label", { className: "field-label", for: "auth-display-name", textContent: "Display Name" }),
          displayNameInput,
        ])
      );
    }
    form.appendChild(
      el("div", { className: "field" }, [
        el("label", { className: "field-label", for: "auth-password", textContent: "Password" }),
        passwordInput,
      ])
    );
    form.appendChild(el("div", { className: "actions-row" }, [submitBtn]));

    const card = el("section", { className: "card auth-card" }, [
      el("div", { className: "section-header" }, [
        el("div", {}, [
          el("h2", {
            className: "section-title",
            textContent: isRegister ? "Create Local Account" : "Sign In to Delta",
          }),
          el("p", {
            className: "section-meta",
            textContent: "Each account keeps its own private JSON file locally on this PC.",
          }),
        ]),
      ]),
      isRegister && hasLegacyData
        ? el("p", {
            className: "notice-inline",
            textContent:
              "Existing V1 data found in delta_data.json — it will be imported into this first account automatically (your original file stays untouched as a backup).",
          })
        : null,
      form,
      el("div", { className: "auth-switch" }, [
        el("span", {
          className: "section-meta",
          textContent: isRegister ? "Already have an account?" : "Need a new account?",
        }),
        el("button", {
          type: "button",
          className: "btn btn-sm",
          textContent: isRegister ? "Sign In" : "Create Account",
          onClick: () => {
            mode = isRegister ? "login" : "register";
            renderForm();
          },
        }),
      ]),
      el("div", { className: "auth-offline-box" }, [
        isOffline
          ? el("p", {
              className: "section-meta hint-text",
              style: "margin: 0 0 8px;",
              textContent: "No PC server connected. You can use Delta offline right on this device (goals, check-ins, bucket list, mind-maps, notes, time, schedule & reports).",
            })
          : null,
        el("button", {
          type: "button",
          className: "btn",
          style: "width: 100%;",
          textContent: "Continue Offline (This Device)",
          onClick: async () => {
            const localUser = enterOfflineMode();
            showBanner("Using Delta offline on this device. All data is saved locally.", "info");
            await onAuthenticated(localUser);
          },
        }),
        el("button", {
          type: "button",
          className: "btn btn-sm",
          style: "width: 100%; margin-top: 8px;",
          textContent: getServerBaseUrl()
            ? `PC Server: ${getServerBaseUrl()}`
            : "Connect to PC Server (Optional)",
          onClick: () => {
            const current = getServerBaseUrl();
            const entered = window.prompt(
              "Enter your PC's Delta URL (started with --lan), or leave blank for offline-only:",
              current || "http://192.168.1."
            );
            if (entered === null) return;
            try {
              setServerBaseUrl(entered);
              showBanner(
                entered.trim()
                  ? `PC Server set to ${entered.trim()}. You can now Sign In or Create Account.`
                  : "Cleared PC Server URL (offline mode).",
                "success"
              );
              renderForm();
            } catch (err) {
              showBanner(err.message, "error");
            }
          },
        }),
      ]),
    ]);

    root.replaceChildren(card);
    usernameInput.focus();
  };

  renderForm();
}
