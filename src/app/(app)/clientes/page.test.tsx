import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import { api } from "../../../../convex/_generated/api";
import { lastQueryArgs, setQuery } from "@/test/convex-mock";
import Page from "./page";

// P2 «Clientes» (ARC-34): prioridad visible, filtros por estado y prioridad
// combinables, y orden «alta primero». Desde ARC-68 los filtros los aplica el
// servidor: aquí se comprueban los argumentos que se envían y se pinta lo que
// devuelve el mock. El mock de Convex se limpia antes y después de cada prueba
// (src/test/setup.ts).

const client = (id: string, saleStatus: string, priority?: string) => ({
  _id: id,
  _creationTime: 0,
  name: `Cliente ${id}`,
  phone: "600000000",
  channel: "web",
  saleStatus,
  ...(priority ? { priority } : {}),
  createdAt: 0,
});

// Orden del servidor: fecha de alta, la más reciente primero.
const CLIENTS = [
  client("1", "interesado", "baja"),
  client("2", "presupuesto", "alta"),
  client("3", "interesado", "alta"),
  client("4", "cerrado"), // documento antiguo sin prioridad → «Media»
  client("5", "interesado", "media"),
];

async function renderPage(clients: unknown[] = CLIENTS) {
  setQuery(api.clients.list, clients);
  await act(async () => {
    render(<Page />);
  });
}

const rows = () =>
  screen
    .queryAllByRole("link")
    .filter((a) => a.getAttribute("href")?.endsWith("?from=p2"))
    .map((a) => a.textContent ?? "");
const rowNames = () => rows().map((text) => text.match(/Cliente \d/)?.[0]);
const chip = (group: string, name: string) =>
  within(screen.getByRole("group", { name: group })).getByRole("button", { name });
const classes = (el: Element | null) => [...(el?.classList ?? [])];
// Botón «Filtros» del móvil (ARC-80) y el panel que controla.
const filtersButton = () => screen.getByRole("button", { name: /^Filtros/ });
const filtersPanel = () =>
  document.getElementById(filtersButton().getAttribute("aria-controls") ?? "");
// Como una persona en el móvil: desplegar antes de pulsar los chips.
const openFilters = () => userEvent.click(filtersButton());
const listArgs = () => lastQueryArgs(api.clients.list);
const clientList = () => screen.getByRole("list");

describe("P2: filtros plegables en el móvil (ARC-80)", () => {
  test("empieza plegado; en el ordenador el panel se ve igual (`md:flex`)", async () => {
    await renderPage();
    expect(filtersButton().getAttribute("aria-expanded")).toBe("false");
    expect(classes(filtersButton())).toContain("md:hidden");
    const panel = filtersPanel();
    expect(panel).not.toBeNull();
    expect(classes(panel)).toEqual(expect.arrayContaining(["hidden", "md:flex"]));
    // Los dos grupos de chips están dentro del panel.
    expect(panel?.querySelectorAll('[role="group"]').length).toBe(2);
  });

  test("«Filtros» despliega y vuelve a plegar", async () => {
    await renderPage();
    await openFilters();
    expect(filtersButton().getAttribute("aria-expanded")).toBe("true");
    expect(classes(filtersPanel())).not.toContain("hidden");
    expect(classes(filtersPanel())).toContain("flex");

    await userEvent.click(filtersButton());
    expect(filtersButton().getAttribute("aria-expanded")).toBe("false");
    expect(classes(filtersPanel())).toContain("hidden");
  });

  test("el número cuenta solo los filtros activos, no el orden", async () => {
    await renderPage();
    await userEvent.click(screen.getByRole("button", { name: "Prioridad" }));
    expect(filtersButton().textContent).toBe("Filtros");

    await openFilters();
    await userEvent.click(chip("Prioridad", "Alta"));
    expect(filtersButton().textContent).toBe("Filtros (1)");
    await userEvent.click(chip("Estado", "Interesado"));
    expect(filtersButton().textContent).toBe("Filtros (2)");

    // Plegar no quita los filtros: el número sigue avisando.
    await userEvent.click(filtersButton());
    expect(filtersButton().textContent).toBe("Filtros (2)");
    expect(listArgs()).toEqual({
      search: "",
      saleStatus: "interesado",
      priority: "alta",
    });

    await openFilters();
    await userEvent.click(chip("Prioridad", "Todas"));
    await userEvent.click(chip("Estado", "Todos"));
    expect(filtersButton().textContent).toBe("Filtros");
  });
});

describe("P2: prioridad (ARC-34)", () => {
  test("cada fila muestra el badge de prioridad, con su color, delante del estado", async () => {
    await renderPage();
    const row = screen.getByRole("link", { name: /Cliente 2/ });
    const [prio, sale] = [...row.querySelectorAll(".rounded-pill")];
    expect(prio.textContent).toBe("Alta");
    expect(classes(prio)).toContain("bg-priority-alta-bg");
    expect(sale.textContent).toBe("Presupuesto enviado");
    // Documento sin prioridad: «Media».
    const old = screen.getByRole("link", { name: /Cliente 4/ });
    const oldPrio = old.querySelector(".rounded-pill");
    expect(oldPrio?.textContent).toBe("Media");
    expect(classes(oldPrio)).toContain("bg-priority-media-bg");
  });

  test("filtro «Alta»: se pide al servidor y el chip queda marcado", async () => {
    await renderPage();
    expect(listArgs()).toEqual({ search: "" });
    await openFilters();
    await userEvent.click(chip("Prioridad", "Alta"));
    expect(listArgs()).toEqual({ search: "", priority: "alta" });
    expect(chip("Prioridad", "Alta").getAttribute("aria-pressed")).toBe("true");
    expect(chip("Prioridad", "Todas").getAttribute("aria-pressed")).toBe("false");
  });

  test("estado y prioridad se combinan; «Todas» y «Todos» los quitan sin enviar null", async () => {
    await renderPage();
    await openFilters();
    await userEvent.click(chip("Prioridad", "Alta"));
    await userEvent.click(chip("Estado", "Interesado"));
    expect(listArgs()).toEqual({
      search: "",
      saleStatus: "interesado",
      priority: "alta",
    });

    await userEvent.click(chip("Prioridad", "Todas"));
    expect(listArgs()).toEqual({ search: "", saleStatus: "interesado" });
    await userEvent.click(chip("Estado", "Todos"));
    // Ni `null` ni claves con `undefined`.
    expect(listArgs()).toStrictEqual({ search: "" });
  });

  test("lo que devuelve el servidor es lo que se pinta", async () => {
    await renderPage([CLIENTS[1], CLIENTS[2]]);
    expect(rowNames()).toEqual(["Cliente 2", "Cliente 3"]);
  });

  test("mientras llega el resultado nuevo se ve el anterior, atenuado y con aria-busy", async () => {
    await renderPage();
    expect(clientList().getAttribute("aria-busy")).not.toBe("true");
    expect(classes(clientList())).not.toContain("opacity-60");

    // El servidor aún no ha respondido a la consulta nueva.
    setQuery(api.clients.list, undefined);
    await openFilters();
    await userEvent.click(chip("Prioridad", "Alta"));
    expect(screen.queryByText("Cargando…")).toBeNull();
    expect(screen.getByRole("group", { name: "Prioridad" })).toBeTruthy();
    expect(rowNames()).toHaveLength(5);
    expect(clientList().getAttribute("aria-busy")).toBe("true");
    expect(classes(clientList())).toContain("opacity-60");

    // Llega la respuesta: filas nuevas y sin aviso.
    setQuery(api.clients.list, [CLIENTS[1], CLIENTS[2]]);
    await userEvent.click(chip("Estado", "Todos"));
    expect(rowNames()).toEqual(["Cliente 2", "Cliente 3"]);
    expect(clientList().getAttribute("aria-busy")).not.toBe("true");
    expect(classes(clientList())).not.toContain("opacity-60");
  });

  test("primera carga: «Cargando…»", async () => {
    // Sin respuesta configurada el mock devuelve `undefined` (cargando).
    await act(async () => {
      render(<Page />);
    });
    expect(screen.getByText("Cargando…")).toBeTruthy();
  });

  test("ordenar por prioridad: alta, media, baja; otra vez vuelve al orden original", async () => {
    await renderPage();
    const sort = screen.getByRole("button", { name: "Prioridad" });
    expect(sort.getAttribute("aria-pressed")).toBe("false");

    await userEvent.click(sort);
    expect(sort.getAttribute("aria-pressed")).toBe("true");
    expect(rowNames()).toEqual([
      "Cliente 2",
      "Cliente 3",
      "Cliente 4",
      "Cliente 5",
      "Cliente 1",
    ]);

    await userEvent.click(sort);
    expect(rowNames()).toEqual([
      "Cliente 1",
      "Cliente 2",
      "Cliente 3",
      "Cliente 4",
      "Cliente 5",
    ]);
  });

  test("filtros sin resultados: mensaje de filtros y los chips siguen", async () => {
    await renderPage();
    await openFilters();
    await userEvent.click(chip("Prioridad", "Baja"));
    // El servidor responde vacío a la combinación.
    setQuery(api.clients.list, []);
    await userEvent.click(chip("Estado", "Cerrado"));
    expect(rowNames()).toEqual([]);
    expect(screen.getByText("Ningún cliente coincide con los filtros.")).toBeTruthy();
    expect(screen.queryByText("Todavía no hay ningún cliente registrado.")).toBeNull();
    expect(chip("Estado", "Cerrado").getAttribute("aria-pressed")).toBe("true");
  });

  test("búsqueda sin resultados (con o sin filtros): mensaje de búsqueda", async () => {
    await renderPage();
    await openFilters();
    await userEvent.click(chip("Prioridad", "Baja"));
    setQuery(api.clients.list, []);
    await userEvent.type(screen.getByRole("searchbox"), "zz");
    expect(
      screen.getByText("No se encontró ningún cliente con ese criterio."),
    ).toBeTruthy();
    expect(screen.queryByText("Ningún cliente coincide con los filtros.")).toBeNull();
    expect(listArgs()).toEqual({ search: "zz", priority: "baja" });
  });

  test("sin clientes: el mensaje de siempre y sin filtros", async () => {
    await renderPage([]);
    expect(screen.getByText("Todavía no hay ningún cliente registrado.")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Prioridad" })).toBeNull();
    expect(screen.queryByText("Ningún cliente coincide con los filtros.")).toBeNull();
  });
});
