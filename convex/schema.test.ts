// Pruebas del esquema ampliado de `clients` (ARC-49, PR A): dirección parcial
// con los 6 subcampos opcionales (lib/addressFields.ts), `updatedAt` opcional y
// los índices nuevos `by_postalCode` y `by_dni`. Escriben directamente con
// `ctx.db` porque esta PR solo cambia el esquema, no las mutations.
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import schema from "./schema";
import { modules } from "./test.setup";

const base = {
  channel: "web" as const,
  saleStatus: "interesado" as const,
  priority: "media" as const,
  createdAt: 1_700_000_000_000,
};

describe("esquema de clients (ARC-49)", () => {
  test("acepta clientes sin dirección, con dirección parcial y con dirección completa", async () => {
    const t = convexTest(schema, modules);
    await t.run(async (ctx) => {
      const sin = await ctx.db.insert("clients", { ...base, name: "Sin dirección" });
      const parcial = await ctx.db.insert("clients", {
        ...base,
        name: "Parcial",
        address: { postalCode: "46001", floorDoor: "3ºB" },
      });
      const completa = await ctx.db.insert("clients", {
        ...base,
        name: "Completa",
        address: {
          street: "Calle Colón",
          number: "10",
          floorDoor: "2ª",
          postalCode: "46004",
          city: "Valencia",
          province: "Valencia",
        },
        updatedAt: base.createdAt,
      });
      expect((await ctx.db.get(sin))?.address).toBeUndefined();
      expect((await ctx.db.get(parcial))?.address).toEqual({
        postalCode: "46001",
        floorDoor: "3ºB",
      });
      expect((await ctx.db.get(completa))?.updatedAt).toBe(base.createdAt);
    });
  });

  test("by_postalCode encuentra solo los clientes con ese código y no los que no tienen dirección", async () => {
    const t = convexTest(schema, modules);
    await t.run(async (ctx) => {
      await ctx.db.insert("clients", {
        ...base,
        name: "A",
        address: { postalCode: "46001", city: "Valencia" },
      });
      await ctx.db.insert("clients", {
        ...base,
        name: "B",
        address: { postalCode: "46001" },
      });
      await ctx.db.insert("clients", {
        ...base,
        name: "C",
        address: { postalCode: "28001" },
      });
      await ctx.db.insert("clients", { ...base, name: "D" });
      await ctx.db.insert("clients", {
        ...base,
        name: "E",
        address: { city: "Sin código" },
      });

      const en46001 = await ctx.db
        .query("clients")
        .withIndex("by_postalCode", (q) => q.eq("address.postalCode", "46001"))
        .collect();
      expect(en46001.map((c) => c.name).sort()).toEqual(["A", "B"]);
    });
  });

  test("by_dni encuentra el cliente por su DNI", async () => {
    const t = convexTest(schema, modules);
    await t.run(async (ctx) => {
      await ctx.db.insert("clients", { ...base, name: "Con DNI", dni: "12345678Z" });
      await ctx.db.insert("clients", { ...base, name: "Sin DNI" });
      const found = await ctx.db
        .query("clients")
        .withIndex("by_dni", (q) => q.eq("dni", "12345678Z"))
        .collect();
      expect(found.map((c) => c.name)).toEqual(["Con DNI"]);
    });
  });
});

// ARC-68: `clients.list` filtra por el índice `by_priority_createdAt` y declara
// `priority` obligatoria en `returns`. Eso solo es correcto si ningún cliente
// puede existir sin prioridad: el schema la exige y Convex (y convex-test)
// validan cada escritura contra él.
describe("prioridad obligatoria en clients (ARC-68)", () => {
  test("rechaza guardar un cliente sin prioridad", async () => {
    const t = convexTest(schema, modules);
    const sinPrioridad = {
      name: "Sin prioridad",
      channel: base.channel,
      saleStatus: base.saleStatus,
      createdAt: base.createdAt,
    };
    await expect(
      t.run((ctx) =>
        ctx.db.insert("clients", sinPrioridad as typeof sinPrioridad & typeof base),
      ),
    ).rejects.toThrow(/priority/);
    const count = await t.run(
      async (ctx) => (await ctx.db.query("clients").collect()).length,
    );
    expect(count).toBe(0);
    // Control: el mismo cliente con prioridad sí se guarda.
    await t.run((ctx) =>
      ctx.db.insert("clients", { ...sinPrioridad, priority: "media" }),
    );
  });
});
