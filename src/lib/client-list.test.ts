import { describe, expect, test } from "vitest";
import type { Priority } from "../types";
import { clientPriority, sortByPriority } from "./client-list";

// Orden de P2 (ARC-34). Los filtros pasaron al servidor (ARC-68,
// convex/clients.test.ts).

const c = (id: string, priority?: Priority) => ({
  id,
  ...(priority ? { priority } : {}),
});

// Orden de entrada = el del servidor (fecha de alta, la más reciente primero).
const clients = [
  c("1", "baja"),
  c("2", "alta"),
  c("3", "alta"),
  c("4"), // salvaguarda: sin prioridad → «media»
  c("5", "media"),
  c("6", "alta"),
];
const ids = (list: { id: string }[]) => list.map((x) => x.id);

describe("clientPriority", () => {
  test("sin prioridad cuenta como «media» (salvaguarda)", () => {
    expect(clientPriority(c("x"))).toBe("media");
    expect(clientPriority(c("y", "alta"))).toBe("alta");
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
