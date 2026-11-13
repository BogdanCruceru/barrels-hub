import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  emptyLoginCredentials,
  LoginForm,
  loginFieldCopy,
  loginPinConstraints,
} from "./LoginPage";

describe("LoginPage username and PIN form", () => {
  it("does not prefill demo credentials", () => {
    expect(emptyLoginCredentials).toEqual({ pin: "", username: "" });
  });

  it("renders one username and PIN form without an email method selector", () => {
    const html = renderToStaticMarkup(
      createElement(LoginForm, {
        error: "",
        onPinChange: () => undefined,
        onSubmit: () => undefined,
        onUsernameChange: () => undefined,
        pending: false,
        pin: "",
        username: "",
      }),
    );

    expect(html.match(/<form/g)).toHaveLength(1);
    expect(html).toContain(loginFieldCopy.usernameLabel);
    expect(html).toContain(loginFieldCopy.pinLabel);
    expect(html).not.toContain("E-mail");
    expect(html).not.toContain("Metoda de autentificare");
  });

  it("requires a masked, numeric, four-digit PIN", () => {
    const html = renderToStaticMarkup(
      createElement(LoginForm, {
        error: "",
        onPinChange: () => undefined,
        onSubmit: () => undefined,
        onUsernameChange: () => undefined,
        pending: false,
        pin: "",
        username: "",
      }),
    );

    expect(loginPinConstraints).toEqual({
      inputMode: "numeric",
      maxLength: 4,
      minLength: 4,
      pattern: "[0-9]{4}",
    });
    expect(html).toContain('type="password"');
    expect(html).toContain('inputMode="numeric"');
    expect(html).toContain('pattern="[0-9]{4}"');
  });
});
