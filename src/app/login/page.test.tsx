import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { REMEMBERED_EMAIL_KEY, subscribeRememberedEmail } from "@/lib/remembered-email";
import Page from "./page";

// Inicio de sesión (ARC-59): el campo de correo aparece con el último correo
// que entró bien en este navegador; nunca se guarda la contraseña.
//
// Convex Auth no se monta: `signIn` es un espía. Por eso estas pruebas solo
// demuestran el comportamiento de la página y de la utilidad del correo, no el
// del proveedor de autenticación (que también usa `localStorage`).

const { signIn, push } = vi.hoisted(() => ({ signIn: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@convex-dev/auth/react", () => ({ useAuthActions: () => ({ signIn }) }));

// Aislamiento: almacenamiento y espías limpios antes y después de cada prueba
// (el DOM y el mock de Convex los limpia src/test/setup.ts).
function resetLogin() {
  localStorage.clear();
  signIn.mockReset();
  push.mockReset();
}
beforeEach(resetLogin);
afterEach(resetLogin);

const PASSWORD = "secreto-de-prueba";
const emailField = () => screen.getByLabelText("Email") as HTMLInputElement;
const passwordField = () => screen.getByLabelText("Contraseña") as HTMLInputElement;
const submit = () =>
  userEvent.click(screen.getByRole("button", { name: "Iniciar sesión" }));
const storedValues = () =>
  Array.from({ length: localStorage.length }, (_, i) =>
    localStorage.getItem(localStorage.key(i)!),
  );

async function renderLogin() {
  await act(async () => {
    render(<Page />);
  });
}

async function fillAndSubmit(email: string | null) {
  if (email !== null) {
    await userEvent.clear(emailField());
    await userEvent.type(emailField(), email);
  }
  await userEvent.type(passwordField(), PASSWORD);
  await submit();
}

function storageEvent(key: string | null) {
  act(() => {
    window.dispatchEvent(new StorageEvent("storage", { key }));
  });
}

describe("Login: correo recordado (ARC-59)", () => {
  test("sin correo recordado, el campo está vacío", async () => {
    await renderLogin();
    expect(emailField().value).toBe("");
  });

  test("con correo recordado, el campo lo muestra y se puede cambiar", async () => {
    localStorage.setItem(REMEMBERED_EMAIL_KEY, "monica@arco.test");
    await renderLogin();
    expect(emailField().value).toBe("monica@arco.test");
    await userEvent.clear(emailField());
    await userEvent.type(emailField(), "otra@arco.test");
    expect(emailField().value).toBe("otra@arco.test");
  });

  test("entrada correcta: entra, navega a P1 y recuerda solo el correo", async () => {
    signIn.mockResolvedValue({ signingIn: true });
    await renderLogin();
    await fillAndSubmit("  monica@arco.test  ");
    expect(signIn).toHaveBeenCalledWith("password", {
      email: "monica@arco.test",
      password: PASSWORD,
      flow: "signIn",
    });
    expect(push).toHaveBeenCalledWith("/");
    expect(localStorage.getItem(REMEMBERED_EMAIL_KEY)).toBe("monica@arco.test");
    expect(storedValues().some((value) => value?.includes(PASSWORD))).toBe(false);
  });

  for (const [caso, before] of [
    ["sin correo previo", null],
    ["con otro correo previo", "antonio@arco.test"],
  ] as const) {
    test(`entrada rechazada (${caso}): error, no navega y no cambia el recordado`, async () => {
      if (before) localStorage.setItem(REMEMBERED_EMAIL_KEY, before);
      signIn.mockRejectedValue(new Error("InvalidSecret"));
      await renderLogin();
      await fillAndSubmit("monica@arco.test");
      expect(
        screen.getByText("Email o contraseña incorrectos. Inténtalo de nuevo."),
      ).toBeTruthy();
      expect(push).not.toHaveBeenCalled();
      expect(localStorage.getItem(REMEMBERED_EMAIL_KEY)).toBe(before);
    });
  }

  test("`signingIn: false` cuenta como fallo: error, no navega y no recuerda", async () => {
    signIn.mockResolvedValue({ signingIn: false });
    await renderLogin();
    await fillAndSubmit("monica@arco.test");
    expect(
      screen.getByText("Email o contraseña incorrectos. Inténtalo de nuevo."),
    ).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
    expect(localStorage.getItem(REMEMBERED_EMAIL_KEY)).toBeNull();
  });

  test("si falla el almacenamiento de la utilidad, el inicio de sesión sigue", async () => {
    // Solo afecta a la utilidad del correo: el proveedor de Convex Auth no está
    // montado. No demuestra nada sobre entrar con todo el almacenamiento
    // bloqueado.
    const getItem = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("bloqueado");
    });
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("bloqueado");
    });
    signIn.mockResolvedValue({ signingIn: true });
    await renderLogin();
    expect(emailField().value).toBe("");
    await fillAndSubmit("monica@arco.test");
    expect(signIn).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith("/");
    expect(getItem).toHaveBeenCalled();
    expect(setItem).toHaveBeenCalled();
  });

  test("atributos para el gestor de contraseñas", async () => {
    await renderLogin();
    expect(emailField().getAttribute("name")).toBe("email");
    expect(emailField().getAttribute("autocomplete")).toBe("username");
    expect(passwordField().getAttribute("name")).toBe("password");
    expect(passwordField().getAttribute("autocomplete")).toBe("current-password");
  });
});

describe("Login: cambios desde otra pestaña (ARC-59)", () => {
  test("sin haber escrito, el campo sigue al correo recordado (y a su borrado)", async () => {
    await renderLogin();
    localStorage.setItem(REMEMBERED_EMAIL_KEY, "monica@arco.test");
    storageEvent(REMEMBERED_EMAIL_KEY);
    expect(emailField().value).toBe("monica@arco.test");

    localStorage.removeItem(REMEMBERED_EMAIL_KEY);
    storageEvent(REMEMBERED_EMAIL_KEY);
    expect(emailField().value).toBe("");
  });

  test("lo que la persona ya ha escrito se conserva", async () => {
    await renderLogin();
    await userEvent.type(emailField(), "escrito@arco.test");
    localStorage.setItem(REMEMBERED_EMAIL_KEY, "monica@arco.test");
    storageEvent(REMEMBERED_EMAIL_KEY);
    expect(emailField().value).toBe("escrito@arco.test");
  });

  test("la suscripción solo avisa por esta clave o por un borrado total", () => {
    const onChange = vi.fn();
    const unsubscribe = subscribeRememberedEmail(onChange);
    storageEvent("otra-clave");
    expect(onChange).not.toHaveBeenCalled();
    storageEvent(REMEMBERED_EMAIL_KEY);
    expect(onChange).toHaveBeenCalledTimes(1);
    storageEvent(null);
    expect(onChange).toHaveBeenCalledTimes(2);
    unsubscribe();
    storageEvent(REMEMBERED_EMAIL_KEY);
    expect(onChange).toHaveBeenCalledTimes(2);
  });
});
