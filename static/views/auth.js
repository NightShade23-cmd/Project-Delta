/**
 * Local Account Sign In / Create Account view for Delta V2.
 */

import { loginAccount, registerAccount } from "../api.js";
import { el } from "../dom.js";

export function renderAuthView(root, { hasUsers, hasLegacyData, onAuthenticated, showBanner }) {
  let mode = hasUsers ? "login" : "register";

  const renderForm = () => {
    const isRegister = mode === "register";

    const usernameInput = el("input", {
      type: "text",
      id: "auth-username",
      placeholder: "e.g., samar",
      autocomplete: "username",
      required: true,
    });
    const displayNameInput = el("input", {
      type: "text",
      id: "auth-display-name",
      placeholder: "e.g., Samar (optional)",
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
    ]);

    root.replaceChildren(card);
    usernameInput.focus();
  };

  renderForm();
}
