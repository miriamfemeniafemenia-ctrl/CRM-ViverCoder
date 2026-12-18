import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ConvexError } from "convex/values";
import { describe, expect, test, vi } from "vitest";
import { ReminderItem } from "./reminder-item";

// Fila de recordatorio de P1 y P3 (ARC-16): marcar como hecho con
// confirmación en la fila, foco y vencidos.

function renderItem(props: Partial<Parameters<typeof ReminderItem>[0]> = {}) {
  const onComplete = vi.fn().mockResolvedValue(null);
  const onDelete = vi.fn().mockResolvedValue(null);
  render(
    <ul>
      <ReminderItem
        date="2026-11-20"
        note="Llamar para confirmar el presupuesto"
        assignedTo="Antonio"
        overdue={false}
        editHref="/clientes/c1/recordatorios/r1/editar"
        onComplete={onComplete}
        onDelete={onDelete}
        {...props}
      />
    </ul>,
  );
  return { item: screen.getByRole("listitem"), onComplete, onDelete };
}

const checkButton = () => screen.getByRole("button", { name: "Marcar como hecho" });

describe("ReminderItem: marcar como hecho (ARC-16)", () => {
  test("el check pide confirmación en la fila, con el foco en «No»", async () => {
    const { item, onComplete } = renderItem();
    await userEvent.click(checkButton());

    expect(within(item).getByText("¿Marcar como hecho?")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "No" }));
    // Mientras confirma, no hay otras acciones.
    expect(screen.queryByRole("button", { name: "Marcar como hecho" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Editar recordatorio" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Eliminar recordatorio" })).toBeNull();
    expect(onComplete).not.toHaveBeenCalled();
  });

  test("«No» cierra sin marcar y el foco vuelve al check", async () => {
    const { onComplete } = renderItem();
    await userEvent.click(checkButton());
    await userEvent.click(screen.getByRole("button", { name: "No" }));

    expect(screen.queryByText("¿Marcar como hecho?")).toBeNull();
    expect(document.activeElement).toBe(checkButton());
    expect(onComplete).not.toHaveBeenCalled();
  });

  test("«Sí» lo marca una sola vez, aunque se pulse dos veces seguidas", async () => {
    let resolve: (v: unknown) => void = () => {};
    const onComplete = vi.fn(() => new Promise((r) => (resolve = r)));
    const { onDelete } = renderItem({ onComplete });
    await userEvent.click(checkButton());
    const yes = screen.getByRole("button", { name: "Sí" });
    await userEvent.click(yes);
    await userEvent.click(yes);

    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onDelete).not.toHaveBeenCalled();
    expect((yes as HTMLButtonElement).disabled).toBe(true);
    resolve(null);
    await waitFor(() => expect(screen.queryByText("¿Marcar como hecho?")).toBeNull());
  });

  test("si falla, muestra el error y deja reintentar", async () => {
    const onComplete = vi.fn().mockRejectedValue(new Error("red"));
    renderItem({ onComplete });
    await userEvent.click(checkButton());
    await userEvent.click(screen.getByRole("button", { name: "Sí" }));

    expect(
      await screen.findByText(
        "No se ha podido marcar el recordatorio como hecho. Inténtalo de nuevo.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("¿Marcar como hecho?")).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Sí" }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  test("un error de negocio muestra su propio texto", async () => {
    const onComplete = vi
      .fn()
      .mockRejectedValue(
        new ConvexError({ userMessage: "El recordatorio ya no existe" }),
      );
    renderItem({ onComplete });
    await userEvent.click(checkButton());
    await userEvent.click(screen.getByRole("button", { name: "Sí" }));

    expect(await screen.findByText("El recordatorio ya no existe")).toBeTruthy();
  });
});

describe("ReminderItem: eliminar", () => {
  test("pide confirmación con el foco en «No»; «No» devuelve el foco a la papelera", async () => {
    const { onDelete, onComplete } = renderItem();
    await userEvent.click(screen.getByRole("button", { name: "Eliminar recordatorio" }));

    expect(screen.getByText("¿Eliminar?")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "No" }));

    await userEvent.click(screen.getByRole("button", { name: "No" }));
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Eliminar recordatorio" }),
    );
    expect(onDelete).not.toHaveBeenCalled();
    expect(onComplete).not.toHaveBeenCalled();
  });

  test("«Sí» elimina y no marca como hecho", async () => {
    const { onDelete, onComplete } = renderItem();
    await userEvent.click(screen.getByRole("button", { name: "Eliminar recordatorio" }));
    await userEvent.click(screen.getByRole("button", { name: "Sí" }));

    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();
  });
});

// Fila entera clicable en P1 (ARC-17): «enlace estirado». jsdom no pinta
// pseudoelementos ni capas: se protegen las clases; el toque real se comprueba
// a mano en el navegador.
const classes = (el: Element | null) => [...(el?.classList ?? [])];
const STRETCHED = ["after:absolute", "after:inset-0", "after:content-['']"];

describe("ReminderItem: fila entera clicable (ARC-17)", () => {
  const p1Props = { clientName: "Laura Gómez", clientHref: "/clientes/c1" };

  test("el nombre es un enlace a la ficha que cubre toda la fila; los botones van encima", () => {
    const { item } = renderItem(p1Props);
    const link = within(item).getByRole("link", { name: "Laura Gómez" });
    expect(link.getAttribute("href")).toBe("/clientes/c1");
    expect(classes(link)).toEqual(expect.arrayContaining(STRETCHED));
    expect(classes(item)).toContain("relative");
    for (const control of [
      within(item).getByRole("button", { name: "Marcar como hecho" }),
      within(item).getByRole("link", { name: "Editar recordatorio" }),
      within(item).getByRole("button", { name: "Eliminar recordatorio" }),
    ]) {
      expect(classes(control)).toEqual(expect.arrayContaining(["relative", "z-10"]));
    }
  });

  for (const [action, opener] of [
    ["marcar como hecho", "Marcar como hecho"],
    ["eliminar", "Eliminar recordatorio"],
  ] as const) {
    test(`al confirmar ${action} no queda ningún enlace; «No» lo devuelve`, async () => {
      const { item } = renderItem(p1Props);
      await userEvent.click(within(item).getByRole("button", { name: opener }));

      expect(within(item).queryAllByRole("link")).toEqual([]);
      expect(within(item).getByText("Laura Gómez")).toBeTruthy();

      await userEvent.click(within(item).getByRole("button", { name: "No" }));
      const link = within(item).getByRole("link", { name: "Laura Gómez" });
      expect(link.getAttribute("href")).toBe("/clientes/c1");
      expect(classes(link)).toEqual(expect.arrayContaining(STRETCHED));
    });
  }

  // El único enlace que queda es el lápiz (editar), sin capa estirada.
  test("sin `clientHref` (P3) la fila no enlaza a la ficha", () => {
    const { item } = renderItem({ clientName: "Laura Gómez" });
    expect(within(item).queryByRole("link", { name: "Laura Gómez" })).toBeNull();
    expect(
      within(item)
        .getAllByRole("link")
        .map((l) => l.getAttribute("href")),
    ).toEqual(["/clientes/c1/recordatorios/r1/editar"]);
  });

  test("con el cliente borrado no hay enlace a la ficha", () => {
    const { item } = renderItem({ clientName: null, clientHref: "/clientes/c1" });
    expect(within(item).getByText("Cliente no disponible")).toBeTruthy();
    expect(
      within(item)
        .getAllByRole("link")
        .map((l) => l.getAttribute("href")),
    ).toEqual(["/clientes/c1/recordatorios/r1/editar"]);
  });
});

describe("ReminderItem: vencido (ARC-16)", () => {
  test("vencido: «Vencido ·» delante de la fecha y borde de aviso", () => {
    const { item } = renderItem({ overdue: true });
    expect(item.textContent).toContain("Vencido · ");
    expect(item.className).toContain("border-warning-border");
    expect(within(item).getByText(/^Vencido · /).className).toContain("text-warning-fg");
  });

  test("no vencido: sin etiqueta ni borde de aviso", () => {
    const { item } = renderItem({ overdue: false });
    expect(item.textContent).not.toContain("Vencido");
    expect(item.className).not.toContain("border-warning-border");
  });
});

describe("ReminderItem: insignia de prioridad del cliente (ARC-35)", () => {
  const p1Props = {
    clientName: "Laura Gómez",
    clientHref: "/clientes/c1",
    clientPriority: "alta" as const,
  };
  const badge = (item: HTMLElement) =>
    item.querySelector<HTMLElement>('[data-testid="client-priority"]');

  test("muestra «Alta» con su color, y «Prioridad» para lectores de pantalla", () => {
    const { item } = renderItem(p1Props);
    const el = badge(item);
    expect(el?.textContent).toBe("Prioridad Alta");
    expect(classes(el)).toContain("bg-priority-alta-bg");
    expect(el?.querySelector(".sr-only")?.textContent).toBe("Prioridad ");
  });

  test("sin la prop (P3) o con `null` (cliente borrado) no hay insignia", () => {
    const p3 = renderItem({ clientName: "Laura Gómez" });
    expect(badge(p3.item)).toBeNull();
    cleanup();
    const borrado = renderItem({ ...p1Props, clientName: null, clientPriority: null });
    expect(badge(borrado.item)).toBeNull();
  });

  test("no es un control y los botones siguen encima del enlace sin enlazar a la ficha", () => {
    const { item } = renderItem(p1Props);
    const el = badge(item)!;
    expect(el.closest("a, button")).toBeNull();
    expect(el.querySelector("a, button")).toBeNull();
    for (const control of [
      within(item).getByRole("button", { name: "Marcar como hecho" }),
      within(item).getByRole("link", { name: "Editar recordatorio" }),
      within(item).getByRole("button", { name: "Eliminar recordatorio" }),
    ]) {
      expect(classes(control)).toEqual(expect.arrayContaining(["relative", "z-10"]));
      expect(control.getAttribute("href")).not.toBe("/clientes/c1");
    }
  });

  test("al confirmar, la insignia sigue y no queda ningún enlace", async () => {
    const { item } = renderItem(p1Props);
    await userEvent.click(
      within(item).getByRole("button", { name: "Marcar como hecho" }),
    );
    expect(badge(item)?.textContent).toBe("Prioridad Alta");
    expect(within(item).queryAllByRole("link")).toEqual([]);
  });
});
