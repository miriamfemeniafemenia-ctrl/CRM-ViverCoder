import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test } from "vitest";
import { api } from "../../../convex/_generated/api";
import { todayISODateMadrid } from "@/lib/reminders";
import { mockMutation, setQuery } from "@/test/convex-mock";
import Page from "./page";

// P1 «Tareas de hoy» (ARC-16/ARC-17): vencidos destacados y marcar como
// hecho. Fechas fijas y lejanas: no dependen del reloj ni de la zona horaria.

const reminder = (id: string, date: string) => ({
  _id: id,
  _creationTime: 0,
  clientId: `c-${id}`,
  clientName: `Cliente ${id}`,
  date,
  note: `Nota ${id}`,
  status: "pendiente",
  createdById: "u1",
  assignedToId: "u1",
});

beforeEach(() => {
  setQuery(api.users.current, { _id: "u1", name: "Mónica" });
  setQuery(api.reminders.listPendingByAssignee, [
    reminder("r-pasado", "2000-01-01"),
    reminder("r-futuro", "2999-12-31"),
  ]);
});

async function renderPage() {
  await act(async () => {
    render(<Page />);
  });
}

const row = (note: string) => screen.getByText(note).closest("li") as HTMLElement;

describe("P1: recordatorios (ARC-16)", () => {
  test("«Hoy»: el pasado sale vencido", async () => {
    await renderPage();
    expect(row("Nota r-pasado").textContent).toContain("Vencido · ");
    expect(screen.queryByText("Nota r-futuro")).toBeNull();
  });

  test("«Próximas»: el futuro no sale vencido", async () => {
    await renderPage();
    await userEvent.click(screen.getByRole("button", { name: "Próximas" }));
    expect(row("Nota r-futuro").textContent).not.toContain("Vencido");
  });

  test("marcar como hecho llama a reminders.complete con su id", async () => {
    const complete = mockMutation(api.reminders.complete);
    complete.mockResolvedValue(null);
    await renderPage();

    const item = row("Nota r-pasado");
    await userEvent.click(
      within(item).getByRole("button", { name: "Marcar como hecho" }),
    );
    await userEvent.click(within(item).getByRole("button", { name: "Sí" }));

    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete).toHaveBeenCalledWith({ id: "r-pasado" });
  });
});

describe("P1: lista vacía (ARC-17)", () => {
  const TODO_AL_DIA = "Todo al día. Sin tareas pendientes hoy.";

  test("«Hoy» sin nada pendiente ni filtros: «Todo al día»", async () => {
    setQuery(api.reminders.listPendingByAssignee, [reminder("r-futuro", "2999-12-31")]);
    await renderPage();
    expect(screen.getByText(TODO_AL_DIA)).toBeTruthy();
    expect(
      screen.queryByText("No tienes recordatorios para hoy ni vencidos."),
    ).toBeNull();
  });

  test("«Hoy» vacía por un filtro: mensaje de filtros, no «Todo al día»", async () => {
    await renderPage();
    await userEvent.selectOptions(
      screen.getByRole("combobox", { name: "Cliente" }),
      "c-r-futuro",
    );
    expect(
      screen.getByText("Ningún recordatorio coincide con los filtros."),
    ).toBeTruthy();
    expect(screen.queryByText(TODO_AL_DIA)).toBeNull();
  });

  test("«Próximas» vacía mantiene su mensaje", async () => {
    setQuery(api.reminders.listPendingByAssignee, [reminder("r-pasado", "2000-01-01")]);
    await renderPage();
    await userEvent.click(screen.getByRole("button", { name: "Próximas" }));
    expect(screen.getByText("No tienes recordatorios próximos.")).toBeTruthy();
    expect(screen.queryByText(TODO_AL_DIA)).toBeNull();
  });
});

describe("P1: orden por prioridad del cliente e insignia (ARC-35)", () => {
  // El mock devuelve la lista desordenada a propósito: la pantalla no puede
  // depender del orden de llegada.
  const today = todayISODateMadrid();
  const withPriority = (
    id: string,
    date: string,
    clientPriority: "alta" | "media" | "baja" | null,
  ) => ({
    ...reminder(id, date),
    ...(clientPriority === null ? { clientName: null } : {}),
    clientPriority,
  });
  const notesInOrder = () =>
    screen.getAllByText(/^Nota /).map((el) => el.textContent?.replace("Nota ", ""));
  const badgeOf = (note: string) =>
    row(note).querySelector('[data-testid="client-priority"]')?.textContent ?? null;

  test("«Hoy»: vencidos y después hoy; en cada grupo prioridad, fecha y `_id`", async () => {
    setQuery(api.reminders.listPendingByAssignee, [
      withPriority("hoy-media", today, "media"),
      withPriority("hoy-alta-2", today, "alta"),
      withPriority("venc-baja", "2000-01-01", "baja"),
      withPriority("venc-alta-reciente", "2000-01-05", "alta"),
      withPriority("hoy-alta-1", today, "alta"),
      withPriority("venc-alta-antiguo", "2000-01-02", "alta"),
    ]);
    await renderPage();
    expect(notesInOrder()).toEqual([
      "venc-alta-antiguo",
      "venc-alta-reciente",
      "venc-baja",
      "hoy-alta-1",
      "hoy-alta-2",
      "hoy-media",
    ]);
  });

  test("«Próximas»: por fecha y, dentro de cada fecha, prioridad y `_id`", async () => {
    setQuery(api.reminders.listPendingByAssignee, [
      withPriority("d2-baja", "2999-12-31", "baja"),
      withPriority("d1-baja", "2999-12-30", "baja"),
      withPriority("d2-alta-2", "2999-12-31", "alta"),
      withPriority("d1-alta", "2999-12-30", "alta"),
      withPriority("d2-alta-1", "2999-12-31", "alta"),
    ]);
    await renderPage();
    await userEvent.click(screen.getByRole("button", { name: "Próximas" }));
    expect(notesInOrder()).toEqual([
      "d1-alta",
      "d1-baja",
      "d2-alta-1",
      "d2-alta-2",
      "d2-baja",
    ]);
  });

  test("cada fila lleva su insignia; el cliente borrado no", async () => {
    setQuery(api.reminders.listPendingByAssignee, [
      withPriority("r-alta", "2000-01-01", "alta"),
      withPriority("r-borrado", "2000-01-02", null),
      withPriority("r-baja", "2000-01-03", "baja"),
    ]);
    await renderPage();
    expect(badgeOf("Nota r-alta")).toBe("Prioridad Alta");
    expect(badgeOf("Nota r-baja")).toBe("Prioridad Baja");
    expect(badgeOf("Nota r-borrado")).toBeNull();
    expect(row("Nota r-borrado").textContent).toContain("Cliente no disponible");
  });

  test("si cambia la prioridad de un cliente, la fila se reordena", async () => {
    setQuery(api.reminders.listPendingByAssignee, [
      withPriority("r1", "2000-01-01", "media"),
      withPriority("r2", "2000-01-01", "baja"),
    ]);
    await renderPage();
    expect(notesInOrder()).toEqual(["r1", "r2"]);

    setQuery(api.reminders.listPendingByAssignee, [
      withPriority("r1", "2000-01-01", "media"),
      withPriority("r2", "2000-01-01", "alta"),
    ]);
    // Volver a pintar: ir a «Próximas» y regresar a «Hoy».
    await userEvent.click(screen.getByRole("button", { name: "Próximas" }));
    await userEvent.click(screen.getByRole("button", { name: /^Hoy/ }));
    expect(notesInOrder()).toEqual(["r2", "r1"]);
    expect(badgeOf("Nota r2")).toBe("Prioridad Alta");
  });
});
