import { describe, expect, test } from "vitest";
import type { Priority, SaleStatus } from "../types";
import { clientPriority, filterClients, sortByPriority } from "./client-list";

// Filtros y orden de P2 (ARC-34).

const c = (id: string, saleStatus: SaleStatus, priority?: Priority) => ({
  id,
  saleStatus,
  ...(priority ? { priority } : {}),
});

// Orden de entrada = el del servidor (fecha de alta, la más reciente primero).
const clients = [
  c("1", "interesado", "baja"),
  c("2", "presupuesto", "alta"),
  c("3", "interesado", "alta"),
  c("4", "cerrado"), // documento antiguo sin prioridad → «media»
  c("5", "interesado", "media"),
  c("6", "perdido", "alta"),
];
const ids = (list: { id: string }[]) => list.map((x) => x.id);

describe("filterClients", () => {
  test("`null` en los dos campos = todos, en el mismo orden", () => {
    expect(ids(filterClients(clients, { saleStatus: null, priority: null }))).toEqual([
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
    ]);
  });

  test("por estado de venta", () => {
    expect(
      ids(filterClients(clients, { saleStatus: "interesado", priority: null })),
    ).toEqual(["1", "3", "5"]);
  });

  test("por prioridad", () => {
    expect(ids(filterClients(clients, { saleStatus: null, priority: "alta" }))).toEqual([
      "2",
      "3",
      "6",
    ]);
  });

  test("los dos combinados", () => {
    expect(
      ids(filterClients(clients, { saleStatus: "interesado", priority: "alta" })),
    ).toEqual(["3"]);
  });

  test("un cliente sin prioridad cuenta como «media»", () => {
    expect(clientPriority(c("x", "cerrado"))).toBe("media");
    expect(ids(filterClients(clients, { saleStatus: null, priority: "media" }))).toEqual([
      "4",
      "5",
    ]);
  });
});

describe("sortByPriority", () => {
  test("alta, media, baja, conservando el orden de entrada dentro de cada una", () => {
    expect(ids(sortByPriority(clients))).toEqual(["2", "3", "6", "4", "5", "1"]);
  });

  test("no modifica el array original", () => {
    const before = ids(clients);
    sortByPriority(clients);
    expect(ids(clients)).toEqual(before);
  });
});
